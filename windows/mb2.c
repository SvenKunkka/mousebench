#include "mb2.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int cmp_double(const void *a, const void *b) {
    double da = *(const double *)a;
    double db = *(const double *)b;
    if (da < db) return -1;
    if (da > db) return 1;
    return 0;
}

static double type7(const double *sorted, int count, double p) {
    if (count <= 1) return sorted[0];
    if (p < 0) p = 0;
    if (p > 1) p = 1;
    double h = (double)(count - 1) * p;
    int lower = (int)floor(h);
    int upper = lower + 1;
    if (upper >= count) upper = count - 1;
    double weight = h - (double)lower;
    return sorted[lower] * (1.0 - weight) + sorted[upper] * weight;
}

static int magnitude(const MbReport *report) {
    return abs((int)report->dx) + abs((int)report->dy);
}

/* 单轴最多走了几个 count。两端都不超过 1 时，中间几拍没有报告不能说明定时有问题。 */
static int axis_peak(const MbReport *report) {
    int ax = abs((int)report->dx);
    int ay = abs((int)report->dy);
    return ax > ay ? ax : ay;
}

static int moving(const MbReport *reports, int count, int index) {
    if (index <= 0 || index >= count) return 0;
    if (magnitude(&reports[index]) >= 1 || magnitude(&reports[index - 1]) >= 1) return 1;
    if (index + 1 < count && magnitude(&reports[index + 1]) >= 1) return 1;
    return 0;
}

static double interval_ms(const MbReport *reports, int index) {
    return (double)(reports[index].time_ns - reports[index - 1].time_ns) / 1000000.0;
}

static int sign_of(int value) {
    if (value > 0) return 1;
    if (value < 0) return -1;
    return 0;
}

static int component(const MbReport *report, int axis_x) {
    return axis_x ? (int)report->dx : (int)report->dy;
}

static double median_values(double *values, int count) {
    if (count <= 0) return 0;
    qsort(values, (size_t)count, sizeof(double), cmp_double);
    return type7(values, count, 0.5);
}

static double nearby_median(const MbReport *reports, int index, int axis_x, int expected) {
    double values[24];
    int count = 0;
    for (int cursor = index - 1; cursor >= 0 && count < 24; cursor--) {
        int value = component(&reports[cursor], axis_x);
        if (sign_of(value) == expected) values[count++] = (double)abs(value);
    }
    if (count >= 3) return median_values(values, count);
    count = 0;
    for (int cursor = index - 1; cursor >= 0 && count < 24; cursor--) {
        int value = component(&reports[cursor], axis_x);
        if (value != 0) values[count++] = (double)abs(value);
    }
    return count == 0 ? 0 : median_values(values, count);
}

static int direction_agrees(const MbReport *reports, int count, int index, int axis_x, int expected) {
    int previous = 0;
    int found = 0;
    for (int cursor = index - 1; cursor >= 0; cursor--) {
        int value = component(&reports[cursor], axis_x);
        if (value != 0) {
            previous = sign_of(value);
            found = 1;
            break;
        }
    }
    if (!found || previous != expected) return 0;
    if (index + 1 < count) {
        int next = component(&reports[index + 1], axis_x);
        if (next != 0 && sign_of(next) != expected) return 0;
    }
    return 1;
}

static void resolve_nominal(const MbReport *reports, int count, int has_nominal, double nominal_hz, double *hertz, double *period_ms) {
    if (has_nominal && nominal_hz > 0) {
        *hertz = nominal_hz;
        *period_ms = 1000.0 / nominal_hz;
        return;
    }
    double *positive = (double *)malloc((size_t)(count > 1 ? count - 1 : 1) * sizeof(double));
    int n = 0;
    if (positive) {
        for (int index = 1; index < count; index++) {
            if (!moving(reports, count, index)) continue;
            double gap = interval_ms(reports, index);
            if (gap > 0.000001) positive[n++] = gap;
        }
    }
    if (n == 0) {
        free(positive);
        *hertz = 1000;
        *period_ms = 1;
        return;
    }
    qsort(positive, (size_t)n, sizeof(double), cmp_double);
    double fast = type7(positive, n, 0.15);
    free(positive);
    const double standards[] = {125, 250, 500, 1000, 2000, 4000, 8000};
    double best = standards[0];
    double best_delta = fabs(1000.0 / best - fast);
    for (int i = 1; i < 7; i++) {
        double delta = fabs(1000.0 / standards[i] - fast);
        if (delta < best_delta) {
            best = standards[i];
            best_delta = delta;
        }
    }
    *hertz = best;
    *period_ms = 1000.0 / best;
}

static int push_event(MbEvent **events, int *count, int *capacity, MbEvent event) {
    if (*count >= *capacity) {
        int next = *capacity == 0 ? 16 : *capacity * 2;
        MbEvent *grown = (MbEvent *)realloc(*events, (size_t)next * sizeof(MbEvent));
        if (!grown) return 0;
        *events = grown;
        *capacity = next;
    }
    (*events)[(*count)++] = event;
    return 1;
}

static MbEvent make_event(const MbReport *reports, int index, int label, double gap) {
    MbEvent event;
    event.index = index;
    event.gap_index = index;
    event.label = label;
    event.interval_ms = gap;
    event.dx = reports[index].dx;
    event.dy = reports[index].dy;
    return event;
}

static int slow_pause(const MbReport *reports, int count, int index, double gap, double period_ms) {
    if (!(gap >= 1.5 * period_ms || gap >= 1.5)) return 0;
    if (magnitude(&reports[index - 1]) > 1 || magnitude(&reports[index]) > 1) return 0;
    int64_t opened = reports[index - 1].time_ns;
    for (int cursor = index; cursor < count; cursor++) {
        double elapsed = (double)(reports[cursor].time_ns - opened) / 1000000.0;
        if (elapsed > 8) break;
        if (magnitude(&reports[cursor]) > 1) return 0;
    }
    return 1;
}

static int find_large(const MbReport *reports, int count, int index, double gap, double period_ms, MbEvent *out) {
    if (!(gap >= 1.5 * period_ms && gap >= 1.5)) return 0;
    int64_t opened = reports[index - 1].time_ns;
    for (int cursor = index; cursor < count; cursor++) {
        double elapsed = (double)(reports[cursor].time_ns - opened) / 1000000.0;
        /* 空档之后的第一笔总要看，空档再长也一样。再往后的只看到空档打开后 8 ms。 */
        if (cursor > index && elapsed > 8) break;
        if (elapsed < 0.8) continue;
        int dx = (int)reports[cursor].dx;
        int dy = (int)reports[cursor].dy;
        int axis_x = abs(dx) >= abs(dy);
        int value = axis_x ? dx : dy;
        int expected = sign_of(value);
        if (expected == 0) continue;
        if (!direction_agrees(reports, count, cursor, axis_x, expected)) continue;
        double baseline = nearby_median(reports, cursor, axis_x, expected);
        if (baseline > 0 && (double)abs(value) >= 6.0 * baseline) {
            *out = make_event(reports, cursor, MB_LONG, gap);
            out->gap_index = index;
            return 1;
        }
    }
    return 0;
}

static int batch_length(const MbReport *reports, int count, int index, double gap, double period_ms) {
    if (!(gap >= 1.5 * period_ms || gap >= 1.5)) return 0;
    int burst = 0;
    for (int cursor = index + 1; cursor < count; cursor++) {
        if (interval_ms(reports, cursor) >= 0.02) break;
        burst++;
    }
    return burst >= 2 ? burst : 0;
}

static double recent_magnitude(const MbReport *reports, int index) {
    double values[24];
    int count = 0;
    for (int cursor = index - 1; cursor >= 0 && count < 24; cursor--) {
        int mag = magnitude(&reports[cursor]);
        if (mag > 1) values[count++] = (double)mag;
    }
    if (count >= 3) return median_values(values, count);
    if (count == 0) return 1;
    return median_values(values, count);
}

static int displacement_near_normal(const MbReport *report, double baseline) {
    double mag = (double)magnitude(report);
    if (mag == 0) return 1;
    double limit = 2.0 * baseline;
    if (limit < 2) limit = 2;
    return mag <= limit;
}

static int is_late(const MbReport *reports, int count, int index, double gap, double period_ms) {
    if (!(gap > 1.5 * period_ms)) return 0;
    double extra = gap - period_ms;
    if (!(extra > 0)) return 0;
    double baseline = recent_magnitude(reports, index);
    if (!displacement_near_normal(&reports[index], baseline)) return 0;
    double saved = 0;
    for (int steps = 1; index + steps < count && steps <= 8; steps++) {
        double follow = interval_ms(reports, index + steps);
        if (follow < 0.02) return 0;
        if (!displacement_near_normal(&reports[index + steps], baseline)) return 0;
        if (follow < period_ms) saved += period_ms - follow;
        if (saved >= 0.5 * extra) return 1;
    }
    return 0;
}

static int find_short(const MbReport *reports, int count, int index, MbEvent *out) {
    double gap = interval_ms(reports, index);
    if (gap < 0.37 || gap > 0.60) return 0;
    int last = index + 2;
    if (last > count - 1) last = count - 1;
    for (int cursor = index; cursor <= last; cursor++) {
        int dx = (int)reports[cursor].dx;
        int dy = (int)reports[cursor].dy;
        int axis_x = abs(dx) >= abs(dy);
        int value = axis_x ? dx : dy;
        int expected = sign_of(value);
        if (expected == 0) continue;
        double baseline = nearby_median(reports, cursor, axis_x, expected);
        if (baseline <= 0) continue;
        double ratio = (double)abs(value) / baseline;
        if (ratio >= 2.4 && ratio < 6.0) {
            *out = make_event(reports, cursor, MB_SHORT, gap);
            return 1;
        }
    }
    return 0;
}

void mb_events_free(MbEvent *events) {
    free(events);
}

void mb_diagnose(const MbReport *reports, int count, int has_nominal, double nominal_hz, MbEvent **events, int *event_count) {
    *events = NULL;
    *event_count = 0;
    if (count < 2) return;
    double hertz = 0;
    double period_ms = 0;
    resolve_nominal(reports, count, has_nominal, nominal_hz, &hertz, &period_ms);
    (void)hertz;
    uint8_t *claimed = (uint8_t *)calloc((size_t)count, 1);
    if (!claimed) return;
    MbEvent *list = NULL;
    int n = 0;
    int capacity = 0;
    for (int index = 1; index < count; index++) {
        if (!moving(reports, count, index)) continue;
        double gap = interval_ms(reports, index);
        if (slow_pause(reports, count, index, gap, period_ms)) {
            push_event(&list, &n, &capacity, make_event(reports, index, MB_SLOW, gap));
            continue;
        }
        MbEvent large;
        if (find_large(reports, count, index, gap, period_ms, &large) && !claimed[large.index]) {
            claimed[large.index] = 1;
            push_event(&list, &n, &capacity, large);
            continue;
        }
        int burst = batch_length(reports, count, index, gap, period_ms);
        if (burst) {
            push_event(&list, &n, &capacity, make_event(reports, index, MB_BATCH, gap));
            continue;
        }
        if (is_late(reports, count, index, gap, period_ms)) {
            push_event(&list, &n, &capacity, make_event(reports, index, MB_LATE, gap));
        }
    }
    for (int index = 1; index < count; index++) {
        if (!moving(reports, count, index)) continue;
        MbEvent elevated;
        if (find_short(reports, count, index, &elevated)) {
            push_event(&list, &n, &capacity, elevated);
        }
    }
    free(claimed);
    *events = list;
    *event_count = n;
}

static int clamp_score(int value) {
    if (value < 0) return 0;
    if (value > 10000) return 10000;
    return value;
}

static int unit_points(double unit) {
    if (!isfinite(unit)) return 0;
    if (unit < 0) unit = 0;
    if (unit > 1) unit = 1;
    return clamp_score((int)llround(unit * 10000.0));
}

static int penalty_score(int count) {
    int value = 10000 - 5000 * count;
    return value < 0 ? 0 : value;
}

static int weighted(const int *weights, const int *values, int count) {
    int denominator = 0;
    int raw = 0;
    for (int i = 0; i < count; i++) {
        denominator += weights[i];
        raw += weights[i] * values[i];
    }
    if (denominator <= 0) return 0;
    return clamp_score((raw + denominator / 2) / denominator);
}

static double sample_deviation(const double *values, int count, double mean) {
    if (count < 2) return 0;
    double square = 0;
    for (int i = 0; i < count; i++) {
        double delta = values[i] - mean;
        square += delta * delta;
    }
    return sqrt(square / (double)(count - 1));
}

static void count_buttons_wheel(const MbReport *reports, int count, MbScore *out) {
    int was[5] = {0, 0, 0, 0, 0};
    for (int i = 0; i < 5; i++) out->button_presses[i] = 0;
    out->wheel_signed = 0;
    out->wheel_absolute = 0;
    out->path_counts = 0;
    for (int index = 0; index < count; index++) {
        out->path_counts += hypot((double)reports[index].dx, (double)reports[index].dy);
        if (reports[index].wheel != 0) {
            out->wheel_signed += (int)reports[index].wheel;
            out->wheel_absolute += abs((int)reports[index].wheel);
        }
        for (int bit = 0; bit < 5; bit++) {
            int down = (reports[index].buttons & (uint8_t)(1u << bit)) != 0;
            if (down && !was[bit]) out->button_presses[bit] += 1;
            was[bit] = down;
        }
    }
}

static double held_cpi(const MbReport *reports, int count, double distance_cm) {
    if (!(distance_cm > 0)) return -1;
    int active = 0;
    double counts = 0;
    double last = -1;
    for (int index = 0; index < count; index++) {
        int down = (reports[index].buttons & 0x01) != 0;
        if (down) {
            active = 1;
            counts += hypot((double)reports[index].dx, (double)reports[index].dy);
        } else if (active) {
            if (counts >= 1) last = counts / distance_cm * 2.54;
            active = 0;
            counts = 0;
        }
    }
    if (active && counts >= 1) last = counts / distance_cm * 2.54;
    return last;
}

static void blank(MbScore *out, const char *refusal, const char *set_name) {
    memset(out, 0, sizeof(*out));
    snprintf(out->formula, sizeof(out->formula), "%s", MB_FORMULA);
    snprintf(out->refusal, sizeof(out->refusal), "%s", refusal);
    snprintf(out->set_name, sizeof(out->set_name), "%s", set_name);
    out->cpi = -1;
    out->cpi_held = -1;
}

void mb_score(const MbReport *reports, int count, int has_nominal, double nominal_hz, int link, double distance_cm, MbScore *out) {
    blank(out, "", "");
    int empty = 0;
    for (int i = 0; i < count; i++) {
        if (reports[i].dx == 0 && reports[i].dy == 0) empty++;
    }
    out->empty_ratio = count == 0 ? 0 : (double)empty / (double)count;
    count_buttons_wheel(reports, count, out);
    out->cpi = distance_cm > 0 ? out->path_counts / distance_cm * 2.54 : -1;
    out->cpi_held = held_cpi(reports, count, distance_cm);
    if (link == MB_UNSET) {
        snprintf(out->refusal, sizeof(out->refusal), "%s", "未选连接，不出分");
        return;
    }
    const char *set_name = link == MB_WIRED ? "有线" : (link == MB_BLUETOOTH ? "蓝牙" : "2.4G");
    snprintf(out->set_name, sizeof(out->set_name), "%s", set_name);

    MbEvent *events = NULL;
    int event_count = 0;
    mb_diagnose(reports, count, has_nominal, nominal_hz, &events, &event_count);
    uint8_t *slow = (uint8_t *)calloc((size_t)(count > 0 ? count : 1), 1);
    uint8_t *large_gap = (uint8_t *)calloc((size_t)(count > 0 ? count : 1), 1);
    for (int i = 0; i < event_count; i++) {
        if (events[i].label == MB_LONG) {
            out->long_gap_large_count++;
            if (large_gap && events[i].gap_index >= 0 && events[i].gap_index < count) large_gap[events[i].gap_index] = 1;
        }
        else if (events[i].label == MB_SHORT) out->short_gap_count++;
        else if (events[i].label == MB_LATE) out->late_count++;
        else if (events[i].label == MB_BATCH) out->batch_count++;
        else if (events[i].label == MB_SLOW) {
            out->slow_count++;
            if (slow && events[i].index >= 0 && events[i].index < count) slow[events[i].index] = 1;
        }
    }
    mb_events_free(events);

    double hertz = 0;
    double period_ms = 1;
    resolve_nominal(reports, count, has_nominal, nominal_hz, &hertz, &period_ms);
    (void)hertz;
    double threshold = period_ms * 8.0;
    if (threshold < 1.0) threshold = 1.0;

    int radio_like = link == MB_RADIO || link == MB_BLUETOOTH;
    double *intervals = (double *)malloc((size_t)(count > 1 ? count - 1 : 1) * sizeof(double));
    int interval_count = 0;
    /* 间隔稳定只看连续移动里的间隔。慢速停顿不扣分；已经由本套长间隔子分计过的那一段不再重复计入。 */
    double *steady = (double *)malloc((size_t)(count > 1 ? count - 1 : 1) * sizeof(double));
    int steady_count = 0;
    int64_t duration_ns = 0;
    int moving_reports = 0;
    int meaningful = 0;
    uint8_t *seen = (uint8_t *)calloc((size_t)(count > 0 ? count : 1), 1);
    for (int index = 1; index < count; index++) {
        if (!moving(reports, count, index)) continue;
        int64_t dt = reports[index].time_ns - reports[index - 1].time_ns;
        double ms = (double)dt / 1000000.0;
        if (ms > 0 && intervals) intervals[interval_count++] = ms;
        if (slow && slow[index]) continue;
        /* 两端单轴都不超过 1 count 的空档是微动：传感器在中间那几拍本来就可能没有数可报。
           它和慢速停顿一样对待，不算长间隔，不计入有效移动，也不拿来衡量定时。 */
        int micro = (ms >= 1.5 * period_ms || ms >= 1.5) && axis_peak(&reports[index - 1]) <= 1 && axis_peak(&reports[index]) <= 1;
        if (micro) continue;
        if (ms > 0 && steady && !(radio_like && large_gap && large_gap[index])) steady[steady_count++] = ms;
        if (ms + 1e-12 >= threshold) out->wired_long_gap_count++;
        if (dt > 0) duration_ns += dt;
        if (seen) {
            if (!seen[index - 1]) {
                seen[index - 1] = 1;
                moving_reports++;
                if (magnitude(&reports[index - 1]) >= 1) meaningful++;
            }
            if (!seen[index]) {
                seen[index] = 1;
                moving_reports++;
                if (magnitude(&reports[index]) >= 1) meaningful++;
            }
        }
    }
    free(slow);
    free(large_gap);
    free(seen);
    out->duration_seconds = (double)duration_ns / 1000000000.0;
    int too_short = duration_ns < 2000000000LL || interval_count == 0;
    double ratio = moving_reports == 0 ? 0 : (double)meaningful / (double)moving_reports;
    int almost_still = moving_reports > 0 && ratio < 0.05;
    if (too_short || almost_still || !intervals || !steady) {
        snprintf(out->refusal, sizeof(out->refusal), "%s", "记录不够，不出分");
        free(intervals);
        free(steady);
        return;
    }

    /* 测到的回报率仍然用全部移动间隔的中位数。 */
    qsort(intervals, (size_t)interval_count, sizeof(double), cmp_double);
    double median = type7(intervals, interval_count, 0.5);
    free(intervals);
    double measured = median > 0 ? 1000.0 / median : 0;

    /* 有线：计进「有线长间隔」的那一段不再进间隔稳定。门槛取标称门槛和 8 倍实测中位间隔里较大的一个，
       标称填错时不会把正常间隔也拿掉。2.4G 和蓝牙：引出「长间隔后大位移」的那一段已经在上面拿掉了。 */
    if (!radio_like) {
        double long_cut = threshold > 8.0 * median ? threshold : 8.0 * median;
        int kept = 0;
        for (int i = 0; i < steady_count; i++) {
            if (steady[i] + 1e-12 < long_cut) steady[kept++] = steady[i];
        }
        steady_count = kept;
    }
    double stability_ratio = 1;
    if (steady_count >= 2) {
        double sum = 0;
        for (int i = 0; i < steady_count; i++) sum += steady[i];
        double mean = sum / (double)steady_count;
        double deviation = sample_deviation(steady, steady_count, mean);
        double cv = mean > 0 ? deviation / mean : 0;
        qsort(steady, (size_t)steady_count, sizeof(double), cmp_double);
        double steady_median = type7(steady, steady_count, 0.5);
        double p99 = type7(steady, steady_count, 0.99);
        if (steady_median > 0 && p99 > 1.5 * steady_median) stability_ratio *= (1.5 * steady_median) / p99;
        if (cv > 0.15) stability_ratio *= 0.15 / cv;
    }
    free(steady);
    int stability = unit_points(stability_ratio);
    int wired_score = penalty_score(out->wired_long_gap_count);
    int large_score = penalty_score(out->long_gap_large_count);
    int has_spec = has_nominal && nominal_hz > 0;
    int specification = 0;
    if (has_spec) {
        double delta = fabs(measured - nominal_hz) / nominal_hz;
        specification = delta <= 0.10 + 1e-9 ? 10000 : unit_points(fmax(0, 1 - delta));
    } else {
        snprintf(out->specification_note, sizeof(out->specification_note), "%s", "规格未填，这一项没有计入");
    }

    int weights[3];
    int values[3];
    const char *names[3];
    int parts = 0;
    if (radio_like) {
        names[parts] = "长间隔后大位移";
        weights[parts] = 50;
        values[parts] = large_score;
        parts++;
        names[parts] = "间隔稳定";
        weights[parts] = 30;
        values[parts] = stability;
        parts++;
    } else {
        names[parts] = "间隔稳定";
        weights[parts] = 50;
        values[parts] = stability;
        parts++;
        names[parts] = "有线长间隔";
        weights[parts] = 30;
        values[parts] = wired_score;
        parts++;
    }
    if (has_spec) {
        names[parts] = "规格符合";
        weights[parts] = 20;
        values[parts] = specification;
        parts++;
    }
    int lowest = values[0];
    int lowest_index = 0;
    for (int i = 1; i < parts; i++) {
        if (values[i] < lowest) {
            lowest = values[i];
            lowest_index = i;
        }
    }
    out->available = 1;
    out->refusal[0] = 0;
    out->total = weighted(weights, values, parts);
    out->stability = stability;
    out->has_wired_long_gap = radio_like ? 0 : 1;
    out->wired_long_gap = wired_score;
    out->has_long_gap_large = radio_like ? 1 : 0;
    out->long_gap_large = large_score;
    out->has_specification = has_spec;
    out->specification = specification;
    snprintf(out->shortcoming, sizeof(out->shortcoming), "%s", names[lowest_index]);
    out->measured_hz = measured;
}
