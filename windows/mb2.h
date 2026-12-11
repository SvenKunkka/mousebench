#ifndef MOUSEBENCH_MB2_H
#define MOUSEBENCH_MB2_H

#include <stdint.h>

#define MB_FORMULA "mb-2"
#define MB_VERSION "2.0.1"
#define MB_CAPTURE_WINDOWS "Windows Raw Input"
#define MB_CAPTURE_MAC "macOS IOHID"

/* 公开页只读地址。空字符串表示还没有可打开的网址。不要在这里放写入密钥。 */
#define MB_LEADERBOARD_URL "https://svenkunkka.github.io/mousebench-leaderboard/"

enum {
    MB_UNSET = 0,
    MB_WIRED = 1,
    MB_RADIO = 2,
    MB_BLUETOOTH = 3
};

enum {
    MB_LONG = 1,
    MB_SHORT = 2,
    MB_LATE = 3,
    MB_BATCH = 4,
    MB_SLOW = 5
};

typedef struct MbReport {
    int64_t time_ns;
    int32_t dx;
    int32_t dy;
    int32_t wheel;
    uint8_t buttons;
} MbReport;

typedef struct MbEvent {
    int index;
    /* 这件事对应的那一段间隔，记在间隔末尾那一笔的下标上。长间隔后大位移里它可能早于 index。 */
    int gap_index;
    int label;
    double interval_ms;
    int32_t dx;
    int32_t dy;
} MbEvent;

typedef struct MbScore {
    int available;
    char refusal[96];
    char formula[8];
    char set_name[16];
    int total;
    int stability;
    int has_wired_long_gap;
    int wired_long_gap;
    int has_long_gap_large;
    int long_gap_large;
    int has_specification;
    int specification;
    char specification_note[80];
    char shortcoming[40];
    double measured_hz;
    double empty_ratio;
    double duration_seconds;
    int wired_long_gap_count;
    int long_gap_large_count;
    int short_gap_count;
    int late_count;
    int batch_count;
    int slow_count;
    int button_presses[5];
    int wheel_signed;
    int wheel_absolute;
    double path_counts;
    double cpi;
    double cpi_held;
} MbScore;

void mb_diagnose(const MbReport *reports, int count, int has_nominal, double nominal_hz, MbEvent **events, int *event_count);
void mb_events_free(MbEvent *events);
void mb_score(const MbReport *reports, int count, int has_nominal, double nominal_hz, int link, double distance_cm, MbScore *out);

#endif
