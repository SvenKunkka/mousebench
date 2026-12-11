#define WINVER 0x0A00
#define _WIN32_WINNT 0x0A00

#include "mb2.h"
#include "mb_chart.h"

#include <windows.h>
#include <hidsdi.h>
#include <objbase.h>
#include <commdlg.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* 采集在单独线程。时间戳在该线程收到 WM_INPUT 时用 QPC 记下，界面计时器只读已经记下的报告。 */

enum {
    ID_MODEL = 100,
    ID_LINK,
    ID_HZ,
    ID_DPI,
    ID_DISTANCE,
    ID_START,
    ID_STOP,
    ID_SUBMIT,
    ID_OPEN,
    ID_SCORE,
    ID_STATUS,
    ID_DEVICE_COMBO, ID_CHART_TRAJECTORY, ID_CHART_INTERVAL, ID_CHART_SCORE, ID_EXPORT
};

static HINSTANCE g_instance;
static HWND g_window;
static HWND g_model, g_link, g_hz, g_dpi, g_distance, g_score, g_status;
static HWND g_product_label, g_vid_label, g_pid_label, g_device_combo;
static HWND g_start_button, g_stop_button, g_chart;
static HANDLE *g_report_devices;
static int g_mixed;
static int g_chart_mode;
#define CHART_BUCKETS MB_CHART_BUCKETS
#define ChartBucket MbChartBucket
static MbChart g_chart_data;
static MbCaptureIdentity g_capture_identity;
#define g_buckets g_chart_data.buckets
#define g_path_x g_chart_data.path_x
#define g_path_y g_chart_data.path_y
#define g_path_count g_chart_data.path_count
#define g_min_x g_chart_data.min_x
#define g_max_x g_chart_data.max_x
#define g_min_y g_chart_data.min_y
#define g_max_y g_chart_data.max_y
#define g_max_gap g_chart_data.max_gap
#define g_peak_time g_chart_data.peak_time
#define g_duration g_chart_data.duration
static void prepare_chart(void);
static void list_devices(void);

static HFONT g_font;
/* 界面按系统缩放画。96 是 100%。 */
static int g_scale = 96;

/* 记录区一次留够，采集中不搬家也不加锁。采集线程写完一笔才把 g_count 加一，
   界面线程只读 g_count 之前的那些，两边碰不到同一笔。 */
#define MB_MAX_REPORTS 2000000
static MbReport *g_reports;
static volatile LONG g_count;
static HANDLE g_thread;
static DWORD g_thread_id;
static HANDLE g_ready;
static volatile LONG g_raw_state;
static LARGE_INTEGER g_qpc_freq;
/* 下面四个只有采集线程用。 */
static uint8_t g_buttons;
static HANDLE g_abs_device;
static int g_have_abs;
static LONG g_abs_x, g_abs_y;
/* 采集线程只把最近一笔的设备句柄留在这里。产品名和 VID/PID 由界面线程去查，不占采集线程的时间。 */
static PVOID volatile g_seen_device;
/* 下面这些只有界面线程用。 */
static HANDLE g_described_device;
static wchar_t g_product[128];
static unsigned g_vid;
static unsigned g_pid;
static int g_capturing;
static HANDLE g_locked_device;
static LONGLONG g_next_refresh;
static int g_model_edited;
static int g_loading_settings;

static wchar_t *utf8_to_wide(const char *text) {
    int count = MultiByteToWideChar(CP_UTF8, 0, text ? text : "", -1, NULL, 0);
    if (count <= 0) count = 1;
    wchar_t *wide = (wchar_t *)malloc((size_t)count * sizeof(wchar_t));
    if (!wide) return NULL;
    MultiByteToWideChar(CP_UTF8, 0, text ? text : "", -1, wide, count);
    return wide;
}

static char *wide_to_utf8(const wchar_t *text) {
    int count = WideCharToMultiByte(CP_UTF8, 0, text ? text : L"", -1, NULL, 0, NULL, NULL);
    if (count <= 0) count = 1;
    char *utf8 = (char *)malloc((size_t)count);
    if (!utf8) return NULL;
    WideCharToMultiByte(CP_UTF8, 0, text ? text : L"", -1, utf8, count, NULL, NULL);
    return utf8;
}

/* 坐标按 100% 写，这里换成当前缩放下的像素。 */
static int S(int value) {
    return MulDiv(value, g_scale, 96);
}

static HWND make_text(const char *text, int x, int y, int w, int h, int id, DWORD style) {
    wchar_t *wide = utf8_to_wide(text);
    HWND hwnd = CreateWindowExW(0, L"STATIC", wide ? wide : L"", WS_CHILD | WS_VISIBLE | style, S(x), S(y), S(w), S(h), g_window, (HMENU)(INT_PTR)id, g_instance, NULL);
    free(wide);
    SendMessageW(hwnd, WM_SETFONT, (WPARAM)g_font, TRUE);
    return hwnd;
}

static HWND make_edit(int x, int y, int w, int h, int id, DWORD extra) {
    HWND hwnd = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | ES_AUTOHSCROLL | extra, S(x), S(y), S(w), S(h), g_window, (HMENU)(INT_PTR)id, g_instance, NULL);
    SendMessageW(hwnd, WM_SETFONT, (WPARAM)g_font, TRUE);
    return hwnd;
}

static HWND make_button(const char *text, int x, int y, int w, int h, int id) {
    wchar_t *wide = utf8_to_wide(text);
    HWND hwnd = CreateWindowExW(0, L"BUTTON", wide ? wide : L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_PUSHBUTTON, S(x), S(y), S(w), S(h), g_window, (HMENU)(INT_PTR)id, g_instance, NULL);
    free(wide);
    SendMessageW(hwnd, WM_SETFONT, (WPARAM)g_font, TRUE);
    return hwnd;
}

static void set_utf8(HWND hwnd, const char *text) {
    wchar_t *wide = utf8_to_wide(text);
    SetWindowTextW(hwnd, wide ? wide : L"");
    free(wide);
}

static char *get_utf8(HWND hwnd) {
    int length = GetWindowTextLengthW(hwnd);
    wchar_t *wide = (wchar_t *)malloc(((size_t)length + 1) * sizeof(wchar_t));
    if (!wide) return NULL;
    GetWindowTextW(hwnd, wide, length + 1);
    char *utf8 = wide_to_utf8(wide);
    free(wide);
    return utf8;
}

static void data_dir(wchar_t *path, size_t count) {
    wchar_t base[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", base, MAX_PATH);
    if (n == 0 || n >= MAX_PATH) {
        GetModuleFileNameW(NULL, base, MAX_PATH);
        wchar_t *slash = wcsrchr(base, L'\\');
        if (slash) *slash = 0;
    }
    _snwprintf(path, count, L"%s\\MouseBench-R2", base);
    CreateDirectoryW(path, NULL);
}

static void settings_path(wchar_t *path, size_t count) {
    wchar_t dir[MAX_PATH];
    data_dir(dir, MAX_PATH);
    _snwprintf(path, count, L"%s\\settings.txt", dir);
}

static void save_settings(void) {
    char *model = get_utf8(g_model);
    char *hz = get_utf8(g_hz);
    char *dpi = get_utf8(g_dpi);
    char *distance = get_utf8(g_distance);
    int link = (int)SendMessageW(g_link, CB_GETCURSEL, 0, 0);
    if (link < 0) link = 0;
    wchar_t path[MAX_PATH];
    settings_path(path, MAX_PATH);
    FILE *file = _wfopen(path, L"wb");
    if (file) {
        fprintf(file, "link=%d\nmodel=%s\nhz=%s\ndpi=%s\ndistance=%s\n", link, model ? model : "", hz ? hz : "", dpi ? dpi : "", distance ? distance : "");
        fclose(file);
    }
    free(model);
    free(hz);
    free(dpi);
    free(distance);
}

static void load_settings(void) {
    wchar_t path[MAX_PATH];
    settings_path(path, MAX_PATH);
    FILE *file = _wfopen(path, L"rb");
    if (!file) return;
    g_loading_settings = 1;
    char line[512];
    while (fgets(line, sizeof(line), file)) {
        char *nl = strchr(line, '\n');
        if (nl) *nl = 0;
        nl = strchr(line, '\r');
        if (nl) *nl = 0;
        if (strncmp(line, "link=", 5) == 0) {
            SendMessageW(g_link, CB_SETCURSEL, (WPARAM)atoi(line + 5), 0);
        } else if (strncmp(line, "model=", 6) == 0) {
            set_utf8(g_model, line + 6);
        } else if (strncmp(line, "hz=", 3) == 0) {
            set_utf8(g_hz, line + 3);
        } else if (strncmp(line, "dpi=", 4) == 0) {
            set_utf8(g_dpi, line + 4);
        } else if (strncmp(line, "distance=", 9) == 0) {
            set_utf8(g_distance, line + 9);
        }
    }
    fclose(file);
    g_loading_settings = 0;
}

static int parse_positive(const char *text, double *out) {
    if (!text) return 0;
    while (*text == ' ') text++;
    if (*text == 0) return 0;
    char *end = NULL;
    double value = strtod(text, &end);
    if (end == text || value <= 0) return 0;
    *out = value;
    return 1;
}

static int64_t qpc_to_ns(LARGE_INTEGER qpc) {
    int64_t ticks = qpc.QuadPart;
    int64_t freq = g_qpc_freq.QuadPart > 0 ? g_qpc_freq.QuadPart : 1;
    int64_t seconds = ticks / freq;
    int64_t remainder = ticks % freq;
    return seconds * 1000000000LL + (remainder * 1000000000LL) / freq;
}

static void store_product(const wchar_t *text) {
    wcsncpy(g_product, text ? text : L"", 127);
    g_product[127] = 0;
}

static void store_product_utf8(const char *text) {
    wchar_t *wide = utf8_to_wide(text);
    store_product(wide);
    free(wide);
}

/* 读一只鼠标的产品名和 VID/PID。返回 -1 是连设备路径都没读到，0 是读到路径但没有产品名，1 是产品名也读到了。
   product 至少要能放 126 个字符。 */
static int read_device_identity(HANDLE device, wchar_t *product, unsigned *vid, unsigned *pid) {
    product[0] = 0;
    *vid = 0;
    *pid = 0;
    /* RIDI_DEVICENAME 给回来的长度是字符数，不是字节数，含结尾的 0。 */
    UINT chars = 0;
    GetRawInputDeviceInfoW(device, RIDI_DEVICENAME, NULL, &chars);
    if (chars == 0 || chars > 2048) return -1;
    wchar_t *name = (wchar_t *)calloc((size_t)chars + 1, sizeof(wchar_t));
    if (!name) return -1;
    if (GetRawInputDeviceInfoW(device, RIDI_DEVICENAME, name, &chars) == (UINT)-1) {
        free(name);
        return -1;
    }
    HANDLE file = CreateFileW(name, 0, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
    if (file == INVALID_HANDLE_VALUE) {
        file = CreateFileW(name, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
    }
    free(name);
    if (file == INVALID_HANDLE_VALUE) return 0;
    /* 鼠标类设备的 RID_DEVICE_INFO 里没有 VID/PID，要从 HID 这边读。 */
    HIDD_ATTRIBUTES attributes;
    attributes.Size = sizeof(attributes);
    if (HidD_GetAttributes(file, &attributes)) {
        *vid = attributes.VendorID;
        *pid = attributes.ProductID;
    }
    int named = 0;
    if (HidD_GetProductString(file, product, 125 * sizeof(wchar_t))) {
        product[125] = 0;
        named = product[0] != 0;
    } else {
        product[0] = 0;
    }
    CloseHandle(file);
    return named;
}

/* 界面线程调用。查产品名要向设备发请求，可能要几毫秒，所以不放在采集线程里。 */
static void describe_device(HANDLE device) {
    wchar_t product[126];
    unsigned vid = 0;
    unsigned pid = 0;
    int named = read_device_identity(device, product, &vid, &pid);
    g_vid = vid;
    g_pid = pid;
    if (named > 0) store_product(product);
    else store_product_utf8("未能读取产品名");
}

static void push_report(const RAWINPUT *raw, int64_t time_ns) {
    if (!mb_capture_accepts(&g_capture_identity, (uintptr_t)raw->header.hDevice)) return;
    int flags = raw->data.mouse.usButtonFlags;
    if (flags & RI_MOUSE_LEFT_BUTTON_DOWN) g_buttons |= 0x01;
    if (flags & RI_MOUSE_LEFT_BUTTON_UP) g_buttons &= (uint8_t)~0x01;
    if (flags & RI_MOUSE_RIGHT_BUTTON_DOWN) g_buttons |= 0x02;
    if (flags & RI_MOUSE_RIGHT_BUTTON_UP) g_buttons &= (uint8_t)~0x02;
    if (flags & RI_MOUSE_MIDDLE_BUTTON_DOWN) g_buttons |= 0x04;
    if (flags & RI_MOUSE_MIDDLE_BUTTON_UP) g_buttons &= (uint8_t)~0x04;
    if (flags & RI_MOUSE_BUTTON_4_DOWN) g_buttons |= 0x08;
    if (flags & RI_MOUSE_BUTTON_4_UP) g_buttons &= (uint8_t)~0x08;
    if (flags & RI_MOUSE_BUTTON_5_DOWN) g_buttons |= 0x10;
    if (flags & RI_MOUSE_BUTTON_5_UP) g_buttons &= (uint8_t)~0x10;
    int wheel = 0;
    if (flags & RI_MOUSE_WHEEL) {
        short delta = (short)raw->data.mouse.usButtonData;
        wheel = delta / WHEEL_DELTA;
        if (wheel == 0 && delta != 0) wheel = delta > 0 ? 1 : -1;
    }
    int dx = 0;
    int dy = 0;
    int absolute = (raw->data.mouse.usFlags & MOUSE_MOVE_ABSOLUTE) != 0;
    if (absolute) {
        if (g_have_abs && g_abs_device == raw->header.hDevice) {
            dx = raw->data.mouse.lLastX - g_abs_x;
            dy = raw->data.mouse.lLastY - g_abs_y;
        }
        g_abs_x = raw->data.mouse.lLastX;
        g_abs_y = raw->data.mouse.lLastY;
        g_abs_device = raw->header.hDevice;
        g_have_abs = 1;
    } else {
        dx = raw->data.mouse.lLastX;
        dy = raw->data.mouse.lLastY;
    }
    /* 这里只有采集线程在写，所以不用锁。先把这一笔写完整，再把笔数加一交给界面线程。 */
    LONG index = g_count;
    if (g_reports && index < MB_MAX_REPORTS) {
        MbReport *report = &g_reports[index];
        report->time_ns = time_ns;
        report->dx = (int32_t)dx;
        report->dy = (int32_t)dy;
        report->wheel = (int32_t)wheel;
        report->buttons = g_buttons;
        g_report_devices[index] = raw->header.hDevice;
        InterlockedExchange(&g_count, index + 1);
    }
    InterlockedExchangePointer(&g_seen_device, raw->header.hDevice);
}

static LRESULT CALLBACK capture_proc(HWND hwnd, UINT message, WPARAM wp, LPARAM lp) {
    if (message == WM_INPUT) {
        LARGE_INTEGER qpc;
        QueryPerformanceCounter(&qpc);
        /* 鼠标的一笔原始输入放得进一个 RAWINPUT，直接读到栈上，采集线程每一笔都不去碰堆。放不下的不是鼠标，读取会失败。 */
        RAWINPUT raw;
        UINT got = sizeof(raw);
        if (GetRawInputData((HRAWINPUT)lp, RID_INPUT, &raw, &got, sizeof(RAWINPUTHEADER)) != (UINT)-1 && raw.header.dwType == RIM_TYPEMOUSE) {
            push_report(&raw, qpc_to_ns(qpc));
        }
        /* 前台收到的 WM_INPUT 要交回 DefWindowProc 让系统清理。时间已经在上面记下了。 */
        DefWindowProcW(hwnd, message, wp, lp);
        return 0;
    }
    return DefWindowProcW(hwnd, message, wp, lp);
}

static DWORD WINAPI capture_thread(LPVOID unused) {
    (void)unused;
    QueryPerformanceFrequency(&g_qpc_freq);
    WNDCLASSW window_class;
    memset(&window_class, 0, sizeof(window_class));
    window_class.lpfnWndProc = capture_proc;
    window_class.hInstance = g_instance;
    window_class.lpszClassName = L"MouseBenchCapture";
    RegisterClassW(&window_class);
    HWND hwnd = CreateWindowExW(0, L"MouseBenchCapture", L"", 0, 0, 0, 0, 0, HWND_MESSAGE, NULL, g_instance, NULL);
    RAWINPUTDEVICE device;
    device.usUsagePage = 0x01;
    device.usUsage = 0x02;
    device.dwFlags = RIDEV_INPUTSINK;
    device.hwndTarget = hwnd;
    LONG state = RegisterRawInputDevices(&device, 1, sizeof(device)) ? 1 : -1;
    InterlockedExchange(&g_raw_state, state);
    /* 这个线程每一笔只做很少的事。优先级调高，别的线程忙的时候时间戳也少受影响。 */
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
    MSG message;
    PeekMessageW(&message, NULL, WM_USER, WM_USER, PM_NOREMOVE);
    SetEvent(g_ready);
    while (GetMessageW(&message, NULL, 0, 0) > 0) {
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    device.dwFlags = RIDEV_REMOVE;
    device.hwndTarget = NULL;
    RegisterRawInputDevices(&device, 1, sizeof(device));
    if (hwnd) DestroyWindow(hwnd);
    return 0;
}

static void list_devices(void) {
    int previous = (int)SendMessageW(g_device_combo, CB_GETCURSEL, 0, 0);
    HANDLE selected = previous >= 0 ? (HANDLE)SendMessageW(g_device_combo, CB_GETITEMDATA, previous, 0) : NULL;
    int selected_index = -1;
    SendMessageW(g_device_combo, CB_RESETCONTENT, 0, 0);
    UINT count = 0;
    if (GetRawInputDeviceList(NULL, &count, sizeof(RAWINPUTDEVICELIST)) == (UINT)-1) {
        return;
    }
    if (count == 0 || count > 1024) {
        return;
    }
    RAWINPUTDEVICELIST *list = (RAWINPUTDEVICELIST *)malloc(count * sizeof(RAWINPUTDEVICELIST));
    if (!list) {
        return;
    }
    UINT got = GetRawInputDeviceList(list, &count, sizeof(RAWINPUTDEVICELIST));
    if (got == (UINT)-1) {
        free(list);
        return;
    }
    int mouse_count = 0;
    for (UINT i = 0; i < got; i++) {
        if (list[i].dwType != RIM_TYPEMOUSE) continue;
        RID_DEVICE_INFO info;
        info.cbSize = sizeof(info);
        UINT size = sizeof(info);
        if (GetRawInputDeviceInfoW(list[i].hDevice, RIDI_DEVICEINFO, &info, &size) == (UINT)-1) continue;
        wchar_t product[126];
        unsigned vid = 0;
        unsigned pid = 0;
        int named = read_device_identity(list[i].hDevice, product, &vid, &pid);
        if (named < 0) continue;
        if (named == 0) wcscpy(product, L"鼠标");
        wchar_t display[256];
        _snwprintf(display, 256, L"%s (VID %04X PID %04X)", product, vid, pid);
        display[255] = 0;
        int index = (int)SendMessageW(g_device_combo, CB_ADDSTRING, 0, (LPARAM)display);
        SendMessageW(g_device_combo, CB_SETITEMDATA, (WPARAM)index, (LPARAM)list[i].hDevice);
        if (previous >= 0 && selected == list[i].hDevice) selected_index = index;
        mouse_count++;
    }
    free(list);
    if (mouse_count > 0) {
        wchar_t *all = utf8_to_wide("所有设备（混合）");
        SendMessageW(g_device_combo, CB_ADDSTRING, 0, (LPARAM)all);
        free(all);
        SendMessageW(g_device_combo, CB_SETITEMDATA, (WPARAM)mouse_count, (LPARAM)NULL);
        if (previous >= 0 && selected == NULL) selected_index = mouse_count;
    }
    SendMessageW(g_device_combo, CB_SETCURSEL, selected_index >= 0 ? selected_index : 0, 0);
}

static void start_capture(void) {
    if (g_capturing) return;
    int sel = (int)SendMessageW(g_device_combo, CB_GETCURSEL, 0, 0);
    if (sel >= 0) {
        g_locked_device = (HANDLE)SendMessageW(g_device_combo, CB_GETITEMDATA, (WPARAM)sel, 0);
    } else {
        g_locked_device = NULL;
    }
    if (sel < 0) { set_utf8(g_status, "没有可用鼠标，请插入后刷新设备列表。"); return; }
    mb_capture_freeze(&g_capture_identity, (uintptr_t)g_locked_device);
    g_mixed = (g_capture_identity.locked_device == 0);
    if (!g_reports || !g_report_devices) {
        set_utf8(g_status, "记录区没有申请到内存，采集没有启动。");
        return;
    }
    /* 这时采集线程还没有起来，可以直接清零。 */
    InterlockedExchange(&g_count, 0);
    g_buttons = 0;
    g_have_abs = 0;
    g_abs_device = NULL;
    InterlockedExchangePointer(&g_seen_device, NULL);
    g_described_device = NULL;
    g_product[0] = 0;
    g_vid = 0;
    g_pid = 0;
    if (g_locked_device) { describe_device(g_locked_device); g_described_device = g_locked_device; }
    else store_product_utf8("混合采集（无单鼠身份）");
    g_next_refresh = 0;
    InterlockedExchange(&g_raw_state, 0);
    g_ready = CreateEventW(NULL, TRUE, FALSE, NULL);
    g_thread = CreateThread(NULL, 0, capture_thread, NULL, 0, &g_thread_id);
    if (!g_thread) {
        set_utf8(g_status, "采集线程没有启动。");
        return;
    }
    WaitForSingleObject(g_ready, 2000);
    g_capturing = 1;
    EnableWindow(g_device_combo, FALSE);
    g_chart_mode = 0; ShowWindow(g_score, SW_SHOW); ShowWindow(g_chart, SW_HIDE);
    if (g_raw_state < 0) set_utf8(g_status, "Raw Input 没有登记成功。不需要管理员，请确认这是 Windows 10 或 11。");
    else {
        if (g_locked_device) set_utf8(g_status, "正在采集选定设备。请持续画圈，中途不要停顿或抬起鼠标。按空格或回车停止，不必用被测鼠标去点。时间是主机收到报告的 QPC 时刻。");
        else set_utf8(g_status, "正在采集所有设备（混合）。请持续画圈，中途不要停顿或抬起鼠标。按空格或回车停止。时间是主机收到报告的 QPC 时刻。");
    }
    /* 焦点放到「停止」上，空格或回车就能停，被测鼠标不用为了点按钮而停下来。 */
    SetFocus(g_stop_button);
}

static void stop_capture(void) {
    if (!g_capturing) return;
    PostThreadMessageW(g_thread_id, WM_QUIT, 0, 0);
    WaitForSingleObject(g_thread, 3000);
    CloseHandle(g_thread);
    CloseHandle(g_ready);
    g_thread = NULL;
    g_ready = NULL;
    g_capturing = 0;
    save_settings();
    EnableWindow(g_device_combo, TRUE);
    prepare_chart();
    list_devices();
    set_utf8(g_status, g_mixed ? "混合采集已停止：可查看图表及导出原始数据，不能生成单鼠成绩卡。" : "已停止。图表和成绩使用同次主机 QPC 报告。若设备已断开请重新连接。");
}

static void json_escape(FILE *file, const char *text) {
    fputc('"', file);
    for (const unsigned char *cursor = (const unsigned char *)(text ? text : ""); *cursor; cursor++) {
        if (*cursor == '"' || *cursor == '\\') {
            fputc('\\', file);
            fputc(*cursor, file);
        } else if (*cursor == '\n') {
            fputs("\\n", file);
        } else {
            fputc(*cursor, file);
        }
    }
    fputc('"', file);
}

static void submit_card(const MbScore *score) {
    if (!mb_score_eligible(&g_capture_identity, g_capturing, 1)) { set_utf8(g_status, "请停止采集并选择单只设备；混合采集不能提交单鼠成绩卡。"); return; }
    if (!score->available) {
        char text[256];
        snprintf(text, sizeof(text), "%s 成绩卡没有提交。公开页不会因此多出一条。", score->refusal[0] ? score->refusal : "记录不够，不出分");
        set_utf8(g_status, text);
        return;
    }
    GUID guid;
    char id[64];
    if (CoCreateGuid(&guid) == S_OK) {
        snprintf(id, sizeof(id), "%08lx-%04x-%04x-%02x%02x-%02x%02x%02x%02x%02x%02x",
            guid.Data1, guid.Data2, guid.Data3,
            guid.Data4[0], guid.Data4[1], guid.Data4[2], guid.Data4[3],
            guid.Data4[4], guid.Data4[5], guid.Data4[6], guid.Data4[7]);
    } else {
        snprintf(id, sizeof(id), "local-%lu", (unsigned long)GetTickCount());
    }
    char *model = get_utf8(g_model);
    char *hz_text = get_utf8(g_hz);
    char *dpi_text = get_utf8(g_dpi);
    double hz = 0;
    double dpi = 0;
    int has_hz = parse_positive(hz_text, &hz);
    int has_dpi = parse_positive(dpi_text, &dpi);
    int link = (int)SendMessageW(g_link, CB_GETCURSEL, 0, 0);
    const char *connection = "未选";
    if (link == MB_WIRED) connection = "有线";
    else if (link == MB_RADIO) connection = "2.4G";
    else if (link == MB_BLUETOOTH) connection = "蓝牙";
    wchar_t dir[MAX_PATH];
    data_dir(dir, MAX_PATH);
    wchar_t folder[MAX_PATH];
    _snwprintf(folder, MAX_PATH, L"%s\\outbox", dir);
    CreateDirectoryW(folder, NULL);
    wchar_t path[MAX_PATH];
    wchar_t *id_wide = utf8_to_wide(id);
    _snwprintf(path, MAX_PATH, L"%s\\%s.json", folder, id_wide ? id_wide : L"card");
    free(id_wide);
    FILE *file = _wfopen(path, L"wb");
    if (!file) {
        set_utf8(g_status, "成绩卡没有写下来。公开页不会因此多出一条。");
        free(model);
        free(hz_text);
        free(dpi_text);
        return;
    }
    unsigned vid_copy = g_vid;
    unsigned pid_copy = g_pid;
    char *product_utf8 = wide_to_utf8(g_product);
    fprintf(file, "{\n  \"id\": \"%s\",\n  \"formula\": \"%s\",\n  \"capture\": \"%s\",\n  \"connection\": ", id, MB_FORMULA, MB_CAPTURE_WINDOWS);
    json_escape(file, connection);
    fputs(",\n  \"model\": ", file);
    json_escape(file, model && model[0] ? model : "未填型号");
    fprintf(file, ",\n  \"vendorID\": %u,\n  \"productID\": %u", vid_copy, pid_copy);
    fputs(",\n  \"productName\": ", file);
    json_escape(file, product_utf8 ? product_utf8 : "");
    free(product_utf8);
    fprintf(file, ",\n  \"modelEdited\": %s", g_model_edited ? "true" : "false");
    fputs(",\n  \"nominalHertz\": ", file);
    if (has_hz) fprintf(file, "%d", (int)(hz + 0.5));
    else fputs("null", file);
    fputs(",\n  \"nominalDPI\": ", file);
    if (has_dpi) fprintf(file, "%d", (int)(dpi + 0.5));
    else fputs("null", file);
    fprintf(file, ",\n  \"total\": %d,\n  \"subscores\": {", score->total);
    fprintf(file, "\"间隔稳定\": %d", score->stability);
    if (score->has_wired_long_gap) fprintf(file, ", \"有线长间隔\": %d", score->wired_long_gap);
    if (score->has_long_gap_large) fprintf(file, ", \"长间隔后大位移\": %d", score->long_gap_large);
    if (score->has_specification) fprintf(file, ", \"规格符合\": %d", score->specification);
    fprintf(file, "},\n  \"measuredHertz\": %.4f,\n  \"wiredLongGapCount\": %d,\n  \"longGapLargeMoveCount\": %d,\n  \"durationSeconds\": %.4f,\n  \"version\": \"%s\",\n  \"example\": false\n}\n",
        score->measured_hz, score->wired_long_gap_count, score->long_gap_large_count, score->duration_seconds, MB_VERSION);
    fclose(file);
    char status[1200];
    char *path_utf8 = wide_to_utf8(path);
    snprintf(status, sizeof(status), "成绩卡已留在本机：%s。公开页还不会因此自动出现这条。没有上传 dx/dy。%s",
        path_utf8 ? path_utf8 : "",
        MB_LEADERBOARD_URL[0] ? "公开排行只供阅读。" : "还没有公开网址。");
    set_utf8(g_status, status);
    free(path_utf8);
    free(model);
    free(hz_text);
    free(dpi_text);
}

static void open_leaderboard(void) {
    if (MB_LEADERBOARD_URL[0] == 0) {
        set_utf8(g_status, "还没有公开网址。成绩卡只留在本机，公开页不会因此多出一条。");
        return;
    }
    wchar_t *url = utf8_to_wide(MB_LEADERBOARD_URL);
    ShellExecuteW(g_window, L"open", url, NULL, NULL, SW_SHOWNORMAL);
    free(url);
    set_utf8(g_status, "已打开公开排行。读榜不需要密钥。本程序没有上传这条成绩。");
}

/* 已经记下的笔数。这之前的每一笔都写完整了，采集中也可以直接读，不用拷贝。 */
static int recorded_count(void) {
    return (int)InterlockedExchangeAdd(&g_count, 0);
}

static void refresh(void) {
    int count = recorded_count();
    HANDLE seen = (HANDLE)InterlockedCompareExchangePointer(&g_seen_device, NULL, NULL);
    if (!g_mixed && g_locked_device && seen == g_locked_device && seen != g_described_device) {
        g_described_device = seen;
        if (seen) describe_device(seen);
    }
    const wchar_t *product = g_product;
    unsigned vid = g_vid;
    unsigned pid = g_pid;

    if (product[0]) SetWindowTextW(g_product_label, product);
    else set_utf8(g_product_label, "产品名：尚未收到报告");
    char id_text[64];
    if (vid || pid) snprintf(id_text, sizeof(id_text), "VID %04X", vid);
    else snprintf(id_text, sizeof(id_text), "VID —");
    set_utf8(g_vid_label, id_text);
    if (vid || pid) snprintf(id_text, sizeof(id_text), "PID %04X", pid);
    else snprintf(id_text, sizeof(id_text), "PID —");
    set_utf8(g_pid_label, id_text);

    char *hz_text = get_utf8(g_hz);
    char *distance_text = get_utf8(g_distance);
    double hz = 0;
    double distance = 0;
    int has_hz = parse_positive(hz_text, &hz);
    int has_distance = parse_positive(distance_text, &distance);
    int link = (int)SendMessageW(g_link, CB_GETCURSEL, 0, 0);
    if (link < 0) link = 0;
    MbScore score;
    mb_score(g_reports, count, has_hz, hz, link, has_distance ? distance : 0, &score);
    if (g_capture_identity.initialized && !mb_score_eligible(&g_capture_identity, g_capturing, 0)) { score.available = 0; snprintf(score.refusal, sizeof(score.refusal), "混合采集仅供诊断，不生成单鼠分数或成绩卡。"); }
    free(hz_text);
    free(distance_text);

    char body[4096];
    int zeros = 0;
    if (!score.available) {
        snprintf(body, sizeof(body),
            "口径 %s\r\n%s\r\n\r\n报告 %d 笔。零位移、只有按键、只有滚轮的报告都会留下。\r\n空包率 %.2f%%，只显示。\r\n按键 左 %d 右 %d 中 %d 后退 %d 前进 %d\r\n滚轮 净 %d 格，绝对 %d 格\r\n路径计数 %.0f\r\n%s\r\n\r\n提交只把成绩卡留在本机。公开页不会因此自动出现这条。",
            MB_FORMULA,
            score.refusal[0] ? score.refusal : "还没有可以出分的记录。",
            count,
            score.empty_ratio * 100.0,
            score.button_presses[0], score.button_presses[1], score.button_presses[2], score.button_presses[3], score.button_presses[4],
            score.wheel_signed, score.wheel_absolute,
            score.path_counts,
            g_raw_state < 0 ? "Raw Input 没有登记成功。" : "时间是主机收到报告的 QPC 时刻。");
    } else {
        char spec[128];
        if (score.has_specification) {
            double delta = has_hz && hz > 0 ? fabs(score.measured_hz - hz) / hz : 0;
            if (delta > 0.25) snprintf(spec, sizeof(spec), "%d（测到与标称差 %.0f%%，建议核查）", score.specification, delta * 100);
            else snprintf(spec, sizeof(spec), "%d", score.specification);
        } else {
            snprintf(spec, sizeof(spec), "未计入。%s", score.specification_note);
        }
        char cpi[160];
        if (score.cpi < 0) snprintf(cpi, sizeof(cpi), "未填滑动距离，CPI 还没换算。路径计数 %.0f", score.path_counts);
        else if (score.cpi_held < 0) snprintf(cpi, sizeof(cpi), "按整段路径 %.0f CPI。按住左键再划一段才会单列。路径计数 %.0f", score.cpi, score.path_counts);
        else snprintf(cpi, sizeof(cpi), "按住左键那段 %.0f CPI。整段路径 %.0f CPI。路径计数 %.0f", score.cpi_held, score.cpi, score.path_counts);
        char penalty[128];
        if (score.has_wired_long_gap) snprintf(penalty, sizeof(penalty), "有线长间隔子分 %d（%d 次超过门槛）", score.wired_long_gap, score.wired_long_gap_count);
        else snprintf(penalty, sizeof(penalty), "长间隔后大位移子分 %d（%d 件异常）", score.long_gap_large, score.long_gap_large_count);
        snprintf(body, sizeof(body),
            "口径 %s\r\n这一套是%s\r\n总分 %d\r\n短板是%s\r\n间隔稳定 %d\r\n%s\r\n规格符合 %s\r\n\r\n测到 %.0f Hz。这个数只显示，不进入加权。\r\n空包率 %.2f%%，只显示，不进总分。\r\n短间隔后位移抬高 %d 件，只显示，不进总分。\r\n迟到 %d 件，批量到达 %d 件，这两项不进 2.4G 总分。慢速停顿 %d 件，不扣分。\r\n有效移动 %.2f 秒。报告 %d 笔。\r\n%s\r\n按键 左 %d 右 %d 中 %d 后退 %d 前进 %d\r\n滚轮 净 %d 格，绝对 %d 格\r\n\r\n提交只把成绩卡留在本机，不上传 dx/dy。公开页不会因此自动出现这条。",
            MB_FORMULA, score.set_name, score.total, score.shortcoming, score.stability, penalty, spec,
            score.measured_hz, score.empty_ratio * 100.0, score.short_gap_count,
            score.late_count, score.batch_count, score.slow_count,
            score.duration_seconds, count, cpi,
            score.button_presses[0], score.button_presses[1], score.button_presses[2], score.button_presses[3], score.button_presses[4],
            score.wheel_signed, score.wheel_absolute);
    }
    set_utf8(g_score, body);
    (void)zeros;
}

static void prepare_chart(void) {
    if (!mb_chart_prepare(&g_chart_data, g_reports, recorded_count())) set_utf8(g_status,"记录时间无效，无法生成图表。");
}
static LRESULT CALLBACK chart_proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    if(msg!=WM_PAINT) return DefWindowProcW(hwnd,msg,wp,lp);
    PAINTSTRUCT ps; HDC dc=BeginPaint(hwnd,&ps); RECT r; GetClientRect(hwnd,&r); FillRect(dc,&r,(HBRUSH)(COLOR_WINDOW+1)); SetBkMode(dc,TRANSPARENT); SelectObject(dc,g_font);
    int left=S(65), top=S(35), right=r.right-S(25), bottom=r.bottom-S(48), w=right-left, h=bottom-top; Rectangle(dc,left,top,right,bottom);
    if(recorded_count()<2) { const wchar_t *empty=L"停止采集后显示图表；至少需要两笔报告。"; TextOutW(dc,left+10,top+10,empty,(int)wcslen(empty)); EndPaint(hwnd,&ps); return 0; }
    HPEN pen=CreatePen(PS_SOLID,1,RGB(178,112,35)); HGDIOBJ old=SelectObject(dc,pen);
    if(g_chart_mode==1) {
        MbChartTransform transform=mb_chart_transform(&g_chart_data,w,h);
        for(int i=0;i<g_path_count;i++){double px,py; mb_chart_point(transform,w,h,g_path_x[i],g_path_y[i],&px,&py); int x=left+(int)px,y=top+(int)py; if(!i)MoveToEx(dc,x,y,NULL);else LineTo(dc,x,y);}
        TextOutW(dc,left,4,L"累计 dx / dy · 等比例",19);
    } else {
        double ymax=fmax(g_max_gap,0.001); for(int i=0;i<CHART_BUCKETS;i++) if(g_buckets[i].seen){ChartBucket *b=&g_buckets[i]; int x1=left+(int)(b->tlo/fmax(g_duration,0.001)*w), x2=left+(int)(b->thi/fmax(g_duration,0.001)*w); int y1=bottom-(int)(b->lo/ymax*h), y2=bottom-(int)(b->hi/ymax*h); MoveToEx(dc,x1,y1,NULL);LineTo(dc,x2,y2);}
        wchar_t label[160]; for(int i=0;i<=4;i++){int xx=left+w*i/4, yy=bottom-h*i/4; MoveToEx(dc,xx,bottom,NULL);LineTo(dc,xx,bottom+5); _snwprintf(label,160,L"%.1f",g_duration*i/4); TextOutW(dc,xx-S(15),bottom+5,label,(int)wcslen(label)); _snwprintf(label,160,L"%.3f",ymax*i/4); TextOutW(dc,0,yy-S(8),label,(int)wcslen(label)); }
        _snwprintf(label,160,L"间隔 (ms) · 峰值 %.3f ms，时间 %.3f ms",g_max_gap,g_peak_time); TextOutW(dc,left,4,label,(int)wcslen(label)); TextOutW(dc,right-S(80),bottom+S(24),L"时间 (ms)",7);
    }
    SelectObject(dc,old); DeleteObject(pen); EndPaint(hwnd,&ps); return 0;
}
static void export_csv(void) {
    if (g_capturing || recorded_count()==0) { set_utf8(g_status,"请先停止采集并取得报告。"); return; }
    wchar_t path[MAX_PATH]=L"MouseBench.csv"; OPENFILENAMEW ofn; memset(&ofn,0,sizeof(ofn)); ofn.lStructSize=sizeof(ofn); ofn.hwndOwner=g_window; ofn.lpstrFilter=L"CSV (*.csv)\0*.csv\0\0"; ofn.lpstrFile=path; ofn.nMaxFile=MAX_PATH; ofn.lpstrDefExt=L"csv"; ofn.Flags=OFN_OVERWRITEPROMPT|OFN_PATHMUSTEXIST;
    if (!GetSaveFileNameW(&ofn)) return;
    FILE *f=_wfopen(path,L"wb"); if (!f) { set_utf8(g_status,"无法写入所选文件。"); return; }
    char *name=wide_to_utf8(g_product); mb_csv_header(f);
    int n=recorded_count(); for(int i=0;i<n;i++) mb_csv_row(f,&g_reports[i],name?name:"",g_mixed?0:g_vid,g_mixed?0:g_pid,(uintptr_t)g_report_devices[i]);
    free(name); if (fclose(f)!=0) set_utf8(g_status,"CSV 写入失败，请检查目标。"); else set_utf8(g_status,"已导出同次采集 CSV；时间为主机 QPC，包含零位移、按键和滚轮报告。");
}
static void on_command(int id) {
    if (id == ID_CHART_SCORE || id == ID_CHART_TRAJECTORY || id == ID_CHART_INTERVAL) {
        if (g_capturing && id != ID_CHART_SCORE) { set_utf8(g_status,"停止后查看图表，避免影响采集。"); return; }
        g_chart_mode = id == ID_CHART_SCORE ? 0 : (id == ID_CHART_TRAJECTORY ? 1 : 2);
        ShowWindow(g_score, g_chart_mode ? SW_HIDE : SW_SHOW); ShowWindow(g_chart, g_chart_mode ? SW_SHOW : SW_HIDE); InvalidateRect(g_chart,NULL,TRUE);
    } else if (id == ID_EXPORT) { export_csv();
    } else if (id == ID_START) {
        start_capture();
    } else if (id == ID_STOP) {
        stop_capture();
        refresh();
    } else if (id == ID_SUBMIT) {
        save_settings();
        refresh();
        char *hz_text = get_utf8(g_hz);
        char *distance_text = get_utf8(g_distance);
        double hz = 0;
        double distance = 0;
        int has_hz = parse_positive(hz_text, &hz);
        int has_distance = parse_positive(distance_text, &distance);
        int link = (int)SendMessageW(g_link, CB_GETCURSEL, 0, 0);
        MbScore score;
        mb_score(g_reports, recorded_count(), has_hz, hz, link < 0 ? 0 : link, has_distance ? distance : 0, &score);
        free(hz_text);
        free(distance_text);
        submit_card(&score);
    } else if (id == ID_OPEN) {
        open_leaderboard();
    }
}

static LRESULT CALLBACK window_proc(HWND hwnd, UINT message, WPARAM wp, LPARAM lp) {
    switch (message) {
    case WM_DEVICECHANGE:
        if (!g_capturing) list_devices();
        else set_utf8(g_status,"设备状态发生变化；采集身份已锁定，若设备断开请停止并重新连接。");
        return 0;
    case WM_COMMAND:
        if (LOWORD(wp) == ID_DEVICE_COMBO && HIWORD(wp) == CBN_DROPDOWN && !g_capturing) { list_devices(); return 0; }
        if (HIWORD(wp) == EN_CHANGE && LOWORD(wp) == ID_MODEL) {
            if (!g_loading_settings) g_model_edited = 1;
        } else {
            on_command(LOWORD(wp));
        }
        return 0;
    case WM_TIMER:
        if (g_capturing) {
            LARGE_INTEGER now;
            QueryPerformanceCounter(&now);
            if (now.QuadPart >= g_next_refresh) {
                refresh();
                /* 记录越长，算一遍分越久。界面算分最多占自己十分之一的时间，免得和采集线程抢处理器。 */
                LARGE_INTEGER done;
                QueryPerformanceCounter(&done);
                g_next_refresh = done.QuadPart + 9 * (done.QuadPart - now.QuadPart);
            }
        }
        return 0;
    case WM_DESTROY:
        save_settings();
        if (g_capturing) stop_capture();
        PostQuitMessage(0);
        return 0;
    default:
        return DefWindowProcW(hwnd, message, wp, lp);
    }
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE previous, PWSTR command, int show) {
    (void)previous;
    (void)command;
    g_instance = instance;
    g_locked_device = NULL;
    g_model_edited = 0;
    g_loading_settings = 0;
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    /* 只占地址和提交额度，真正用到哪一页才给哪一页物理内存。 */
    g_report_devices = (HANDLE *)VirtualAlloc(NULL, (SIZE_T)MB_MAX_REPORTS * sizeof(HANDLE), MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
    g_reports = (MbReport *)VirtualAlloc(NULL, (SIZE_T)MB_MAX_REPORTS * sizeof(MbReport), MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
    /* 清单声明了感知系统缩放，系统不会替这个窗口放大，所以坐标和字号要自己按缩放换算。
       放大后窗口超出工作区时退到刚好放得下的比例。 */
    HDC screen = GetDC(NULL);
    if (screen) {
        g_scale = GetDeviceCaps(screen, LOGPIXELSY);
        ReleaseDC(NULL, screen);
    }
    if (g_scale < 96) g_scale = 96;
    RECT work;
    if (SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0)) {
        int fit_x = MulDiv(work.right - work.left, 96, 980);
        int fit_y = MulDiv(work.bottom - work.top, 96, 760);
        int fit = fit_x < fit_y ? fit_x : fit_y;
        if (fit < 96) fit = 96;
        if (g_scale > fit) g_scale = fit;
    }
    g_font = CreateFontW(S(18), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Microsoft YaHei");
    WNDCLASSW window_class;
    memset(&window_class, 0, sizeof(window_class));
    window_class.lpfnWndProc = window_proc;
    window_class.hInstance = instance;
    window_class.hCursor = LoadCursor(NULL, IDC_ARROW);
    window_class.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
    window_class.lpszClassName = L"MouseBenchWindow";
    RegisterClassW(&window_class);
    wchar_t *title = utf8_to_wide("MouseBench  mb-2");
    g_window = CreateWindowExW(0, L"MouseBenchWindow", title, WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, S(980), S(760), NULL, NULL, instance, NULL);
    free(title);
    WNDCLASSW chart_class; memset(&chart_class,0,sizeof(chart_class)); chart_class.lpfnWndProc=chart_proc; chart_class.hInstance=instance; chart_class.hbrBackground=(HBRUSH)(COLOR_WINDOW+1); chart_class.lpszClassName=L"MouseBenchChart"; RegisterClassW(&chart_class);
    make_text("产品名", 16, 16, 70, 24, 0, 0);
    g_product_label = make_text("产品名：尚未收到报告", 90, 16, 520, 24, 0, 0);
    g_vid_label = make_text("VID —", 620, 16, 120, 24, 0, 0);
    g_pid_label = make_text("PID —", 750, 16, 120, 24, 0, 0);
    make_text("采集设备", 16, 52, 70, 24, 0, 0);
    g_device_combo = CreateWindowExW(0, L"COMBOBOX", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | CBS_DROPDOWNLIST, S(90), S(48), S(400), S(200), g_window, (HMENU)ID_DEVICE_COMBO, instance, NULL);
    SendMessageW(g_device_combo, WM_SETFONT, (WPARAM)g_font, TRUE);
    make_text("型号", 16, 88, 48, 24, 0, 0);
    g_model = make_edit(68, 84, 180, 26, ID_MODEL, 0);
    make_text("连接", 260, 88, 48, 24, 0, 0);
    g_link = CreateWindowExW(0, L"COMBOBOX", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | CBS_DROPDOWNLIST, S(312), S(84), S(110), S(200), g_window, (HMENU)ID_LINK, instance, NULL);
    SendMessageW(g_link, WM_SETFONT, (WPARAM)g_font, TRUE);
    const char *links[] = {"未选", "有线", "2.4G", "蓝牙"};
    for (int i = 0; i < 4; i++) {
        wchar_t *item = utf8_to_wide(links[i]);
        SendMessageW(g_link, CB_ADDSTRING, 0, (LPARAM)item);
        free(item);
    }
    SendMessageW(g_link, CB_SETCURSEL, 0, 0);
    make_text("标称回报率", 436, 88, 88, 24, 0, 0);
    g_hz = make_edit(528, 84, 80, 26, ID_HZ, ES_NUMBER);
    make_text("标称 DPI", 620, 88, 72, 24, 0, 0);
    g_dpi = make_edit(696, 84, 80, 26, ID_DPI, ES_NUMBER);
    make_text("滑动距离 cm", 16, 124, 100, 24, 0, 0);
    g_distance = make_edit(120, 120, 80, 26, ID_DISTANCE, 0);
    g_start_button = make_button("开始采集", 220, 118, 110, 30, ID_START);
    g_stop_button = make_button("停止", 340, 118, 80, 30, ID_STOP);
    make_button("提交成绩卡", 430, 118, 120, 30, ID_SUBMIT);
    make_button("打开公开排行", 560, 118, 140, 30, ID_OPEN);
    make_button("成绩", 16, 156, 70, 28, ID_CHART_SCORE);
    make_button("轨迹", 90, 156, 70, 28, ID_CHART_TRAJECTORY);
    make_button("间隔", 164, 156, 70, 28, ID_CHART_INTERVAL);
    make_button("导出 CSV", 240, 156, 100, 28, ID_EXPORT);
    g_chart=CreateWindowExW(WS_EX_CLIENTEDGE,L"MouseBenchChart",L"",WS_CHILD,S(16),S(190),S(930),S(430),g_window,NULL,instance,NULL);
    g_score = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"", WS_CHILD | WS_VISIBLE | ES_MULTILINE | ES_READONLY | WS_VSCROLL | ES_AUTOVSCROLL, S(16), S(190), S(930), S(430), g_window, (HMENU)ID_SCORE, instance, NULL);
    SendMessageW(g_score, WM_SETFONT, (WPARAM)g_font, TRUE);
    g_status = make_text("时间是主机收到报告的 QPC 时刻，适合看相对稳定性，不能当固件定频证据。手填的规格会记在这台电脑上。", 16, 640, 930, 48, ID_STATUS, 0);
    list_devices();
    load_settings();
    refresh();
    SetTimer(g_window, 1, 250, NULL);
    ShowWindow(g_window, show);
    UpdateWindow(g_window);
    MSG message;
    while (GetMessageW(&message, NULL, 0, 0) > 0) {
        /* 按住不放产生的重复按键不算，免得「开始」之后又被同一次按键停掉。 */
        int fresh_key = message.message == WM_KEYDOWN && !(message.lParam & (1L << 30));
        /* 采集中空格或回车就是停止。用被测鼠标在窗口里点过别处、焦点离开了「停止」也一样。
           只有两种情况让开：正在填写的输入框，和别的按钮，它们照常用这两个键。 */
        if (g_capturing && fresh_key && (message.wParam == VK_SPACE || message.wParam == VK_RETURN)) {
            HWND focus = GetFocus();
            int typing = focus == g_model || focus == g_hz || focus == g_dpi || focus == g_distance;
            int other_button = focus && focus != g_stop_button && GetParent(focus) == g_window
                && (SendMessageW(focus, WM_GETDLGCODE, 0, 0) & (DLGC_DEFPUSHBUTTON | DLGC_UNDEFPUSHBUTTON));
            if (!typing && !other_button) {
                SendMessageW(g_window, WM_COMMAND, MAKEWPARAM(ID_STOP, BN_CLICKED), (LPARAM)g_stop_button);
                continue;
            }
        }
        /* 回车按下当前有焦点的按钮。这个窗口不是对话框，系统不会替它记默认按钮，所以这里自己转成一次点击。 */
        if (fresh_key && message.wParam == VK_RETURN) {
            HWND focus = GetFocus();
            if (focus && GetParent(focus) == g_window && (SendMessageW(focus, WM_GETDLGCODE, 0, 0) & (DLGC_DEFPUSHBUTTON | DLGC_UNDEFPUSHBUTTON))) {
                SendMessageW(g_window, WM_COMMAND, MAKEWPARAM(GetDlgCtrlID(focus), BN_CLICKED), (LPARAM)focus);
                continue;
            }
        }
        /* Tab 换焦点，空格按下当前按钮，交给系统的对话框键盘处理。 */
        if (IsDialogMessageW(g_window, &message)) continue;
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    CoUninitialize();
    return 0;
}
