#include "mb2.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures = 0;

static void expect_int(int actual, int expected, const char *message) {
    if (actual != expected) {
        failures++;
        printf("FAIL %s: %d != %d\n", message, actual, expected);
    }
}

static void expect_true(int condition, const char *message) {
    if (!condition) {
        failures++;
        printf("FAIL %s\n", message);
    }
}

static MbReport *steady(int64_t interval_ns, int count, int32_t dx) {
    MbReport *reports = (MbReport *)calloc((size_t)count, sizeof(MbReport));
    int64_t time = 0;
    for (int index = 0; index < count; index++) {
        if (index > 0) time += interval_ns;
        reports[index].time_ns = time;
        reports[index].dx = dx;
    }
    return reports;
}

static MbReport *from_steps(const int64_t *dt, const int32_t *dx, int count) {
    MbReport *reports = (MbReport *)calloc((size_t)count, sizeof(MbReport));
    int64_t time = 0;
    for (int index = 0; index < count; index++) {
        if (index > 0) time += dt[index];
        reports[index].time_ns = time;
        reports[index].dx = dx[index];
    }
    return reports;
}

static void test_scores(void) {
    MbReport *fast_reports = steady(125000, 16001, 13);
    MbScore fast;
    mb_score(fast_reports, 16001, 1, 8000, MB_WIRED, 0, &fast);
    expect_int(fast.available, 1, "fast available");
    expect_int(fast.total, 10000, "wired 8000 total");
    expect_int(fast.stability, 10000, "wired 8000 stability");
    expect_int(fast.wired_long_gap, 10000, "wired 8000 long gap score");
    expect_int(fast.specification, 10000, "wired 8000 spec");
    expect_true(strcmp(fast.set_name, "有线") == 0, "set wired");
    free(fast_reports);

    MbReport *slow_reports = steady(1000000, 2001, 13);
    MbScore slow;
    mb_score(slow_reports, 2001, 1, 1000, MB_WIRED, 0, &slow);
    expect_int(slow.total, 10000, "wired 1000 total");
    expect_int(slow.total, fast.total, "absolute hz not weighted");
    free(slow_reports);

    MbReport *off_reports = steady(1000000, 2001, 13);
    MbScore off;
    mb_score(off_reports, 2001, 1, 8000, MB_WIRED, 0, &off);
    expect_int(off.stability, 10000, "off spec stability");
    expect_int(off.specification, 1250, "off spec points");
    expect_true(off.specification != 10000, "spec is not 10000");
    expect_int(off.total, 5250, "off spec total");
    expect_true(off.total < 10000, "off spec total below 10000");
    free(off_reports);

    int gap_count = 20001 + 1;
    int64_t *dt = (int64_t *)calloc((size_t)gap_count, sizeof(int64_t));
    int32_t *dx = (int32_t *)calloc((size_t)gap_count, sizeof(int32_t));
    int cursor = 0;
    for (int index = 0; index < 20001; index++) {
        dt[cursor] = 125000;
        dx[cursor] = 13;
        cursor++;
        if (index == 40) {
            dt[cursor] = 1100000;
            dx[cursor] = 13;
            cursor++;
        }
    }
    MbReport *one = from_steps(dt, dx, cursor);
    MbScore one_score;
    mb_score(one, cursor, 1, 8000, MB_WIRED, 0, &one_score);
    expect_int(one_score.wired_long_gap_count, 1, "one wired gap count");
    expect_int(one_score.wired_long_gap, 5000, "one wired gap score");
    expect_int(one_score.stability, 10000, "one wired gap stability");
    expect_int(one_score.total, 8500, "one wired gap total");
    free(one);

    cursor = 0;
    free(dt);
    free(dx);
    gap_count = 20001 + 2;
    dt = (int64_t *)calloc((size_t)gap_count, sizeof(int64_t));
    dx = (int32_t *)calloc((size_t)gap_count, sizeof(int32_t));
    for (int index = 0; index < 20001; index++) {
        dt[cursor] = 125000;
        dx[cursor] = 13;
        cursor++;
        if (index == 40 || index == 80) {
            dt[cursor] = 1100000;
            dx[cursor] = 13;
            cursor++;
        }
    }
    MbReport *two = from_steps(dt, dx, cursor);
    MbScore two_score;
    mb_score(two, cursor, 1, 8000, MB_WIRED, 0, &two_score);
    expect_int(two_score.wired_long_gap_count, 2, "two wired gap count");
    expect_int(two_score.wired_long_gap, 0, "two wired gap score");
    expect_int(two_score.total, 7000, "two wired gap total");
    free(two);
    free(dt);
    free(dx);

    int radio_count = 8 + 1 + 200000;
    dt = (int64_t *)calloc((size_t)radio_count, sizeof(int64_t));
    dx = (int32_t *)calloc((size_t)radio_count, sizeof(int32_t));
    for (int index = 0; index < radio_count; index++) {
        dt[index] = 125000;
        dx[index] = 13;
    }
    dt[8] = 7397500;
    dx[8] = 701;
    MbReport *radio_reports = from_steps(dt, dx, radio_count);
    MbScore radio;
    mb_score(radio_reports, radio_count, 1, 8000, MB_RADIO, 0, &radio);
    expect_true(strcmp(radio.set_name, "2.4G") == 0, "2.4G set");
    expect_int(radio.long_gap_large_count, 1, "2.4G large count");
    expect_int(radio.long_gap_large, 5000, "2.4G large score");
    expect_int(radio.stability, 10000, "2.4G stability");
    expect_int(radio.specification, 10000, "2.4G spec");
    expect_int(radio.total, 7500, "2.4G total");
    expect_true(radio.long_gap_large != 0, "one large move is not zero");

    MbEvent *events = NULL;
    int event_count = 0;
    mb_diagnose(radio_reports, radio_count, 1, 8000, &events, &event_count);
    int hits = 0;
    int dx_hit = 0;
    for (int i = 0; i < event_count; i++) {
        if (events[i].label == MB_LONG) {
            hits++;
            dx_hit = events[i].dx;
        }
    }
    expect_int(hits, 1, "7.3975 ms dx 701 is one large move");
    expect_int(dx_hit, 701, "large move dx");
    mb_events_free(events);

    MbScore bluetooth;
    mb_score(radio_reports, radio_count, 1, 8000, MB_BLUETOOTH, 0, &bluetooth);
    expect_int(bluetooth.total, 7500, "bluetooth uses the 2.4G formula");
    expect_true(strcmp(bluetooth.set_name, "蓝牙") == 0, "bluetooth set name");
    free(radio_reports);
    free(dt);
    free(dx);

    int raise_count = 20 + 1 + 20000;
    dt = (int64_t *)calloc((size_t)raise_count, sizeof(int64_t));
    dx = (int32_t *)calloc((size_t)raise_count, sizeof(int32_t));
    for (int index = 0; index < 20; index++) {
        dt[index] = 125000;
        dx[index] = -7;
    }
    dt[20] = 524000;
    dx[20] = -22;
    for (int index = 21; index < raise_count; index++) {
        dt[index] = 125000;
        dx[index] = 13;
    }
    MbReport *raised_reports = from_steps(dt, dx, raise_count);
    dt[20] = 125000;
    dx[20] = -7;
    MbReport *flat_reports = from_steps(dt, dx, raise_count);
    MbScore raised;
    MbScore flat;
    mb_score(raised_reports, raise_count, 1, 8000, MB_WIRED, 0, &raised);
    mb_score(flat_reports, raise_count, 1, 8000, MB_WIRED, 0, &flat);
    expect_int(raised.short_gap_count, 1, "short raise is visible");
    expect_int(flat.short_gap_count, 0, "control has no short raise");
    expect_int(raised.total, flat.total, "short raise does not change total");
    expect_int(raised.total, 10000, "short raise still 10000");
    free(raised_reports);
    free(flat_reports);
    free(dt);
    free(dx);

    MbReport *unset_reports = steady(125000, 16001, 13);
    MbScore unset;
    mb_score(unset_reports, 16001, 1, 8000, MB_UNSET, 0, &unset);
    expect_int(unset.available, 0, "unset connection has no score");
    expect_true(strcmp(unset.refusal, "未选连接，不出分") == 0, "unset refusal");
    free(unset_reports);
}

/* 间隔稳定只看连续移动里的间隔。停顿、微动空档、已经由长间隔子分计过的那一段，都不再压低它。 */
static void test_stability_sample(void) {
    /* 1. 慢速停顿 150 ms：不扣分，停多久都一样。 */
    int cap = 20000 + 8 + 2 + 80 + 4000;
    int64_t *dt = (int64_t *)calloc((size_t)cap, sizeof(int64_t));
    int32_t *dx = (int32_t *)calloc((size_t)cap, sizeof(int32_t));
    int n = 0;
    for (int i = 0; i < 20000; i++) { dt[n] = 125000; dx[n] = 13; n++; }
    for (int i = 0; i < 8; i++) { dt[n] = 125000; dx[n] = 1; n++; }
    dt[n] = 150000000; dx[n] = 1; n++;
    dt[n] = 125000; dx[n] = 1; n++;
    for (int i = 0; i < 80; i++) { dt[n] = 125000; dx[n] = 0; n++; }
    for (int i = 0; i < 4000; i++) { dt[n] = 125000; dx[n] = 13; n++; }
    MbReport *paused = from_steps(dt, dx, n);
    MbScore score;
    mb_score(paused, n, 1, 8000, MB_WIRED, 0, &score);
    expect_int(score.slow_count, 1, "150 ms slow pause is labelled");
    expect_int(score.wired_long_gap_count, 0, "slow pause is not a wired long gap");
    expect_int(score.stability, 10000, "slow pause does not lower stability (wired)");
    expect_int(score.total, 10000, "slow pause total (wired)");
    mb_score(paused, n, 1, 8000, MB_RADIO, 0, &score);
    expect_int(score.stability, 10000, "slow pause does not lower stability (2.4G)");
    expect_int(score.total, 10000, "slow pause total (2.4G)");
    free(paused);
    free(dt);
    free(dx);

    /* 2. 有线：一次 100 ms 长间隔只扣「有线长间隔」，总分仍是 8500，间隔多长都一样。 */
    cap = 20001 + 1;
    dt = (int64_t *)calloc((size_t)cap, sizeof(int64_t));
    dx = (int32_t *)calloc((size_t)cap, sizeof(int32_t));
    n = 0;
    for (int i = 0; i < 20001; i++) {
        dt[n] = 125000; dx[n] = 13; n++;
        if (i == 40) { dt[n] = 100000000; dx[n] = 13; n++; }
    }
    MbReport *gap = from_steps(dt, dx, n);
    mb_score(gap, n, 1, 8000, MB_WIRED, 0, &score);
    expect_int(score.wired_long_gap_count, 1, "100 ms wired gap count");
    expect_int(score.wired_long_gap, 5000, "100 ms wired gap score");
    expect_int(score.stability, 10000, "wired long gap is not counted again in stability");
    expect_int(score.total, 8500, "100 ms wired gap total");
    free(gap);
    free(dt);
    free(dx);

    /* 3. 2.4G：一次长间隔后大位移只扣那一项，采集只有两秒多时总分也是 7500。 */
    cap = 8 + 1 + 20000;
    dt = (int64_t *)calloc((size_t)cap, sizeof(int64_t));
    dx = (int32_t *)calloc((size_t)cap, sizeof(int32_t));
    for (int i = 0; i < cap; i++) { dt[i] = 125000; dx[i] = 13; }
    dt[8] = 7397500;
    dx[8] = 701;
    MbReport *radio = from_steps(dt, dx, cap);
    mb_score(radio, cap, 1, 8000, MB_RADIO, 0, &score);
    expect_int(score.long_gap_large_count, 1, "short 2.4G record large count");
    expect_int(score.long_gap_large, 5000, "short 2.4G record large score");
    expect_int(score.stability, 10000, "large-move gap is not counted again in stability");
    expect_int(score.total, 7500, "short 2.4G record total");
    free(radio);
    free(dt);
    free(dx);

    /* 4. 微动空档：两端都只有 1 count，后面 8 ms 内又快起来，所以不算慢速停顿，但也不压低间隔稳定。 */
    cap = 300 * 24;
    dt = (int64_t *)calloc((size_t)cap, sizeof(int64_t));
    dx = (int32_t *)calloc((size_t)cap, sizeof(int32_t));
    n = 0;
    for (int round = 0; round < 300; round++) {
        for (int i = 0; i < 20; i++) { dt[n] = 1000000; dx[n] = 13; n++; }
        dt[n] = 1000000; dx[n] = 1; n++;
        dt[n] = 3000000; dx[n] = 1; n++;
        dt[n] = 2000000; dx[n] = 1; n++;
        dt[n] = 1000000; dx[n] = 2; n++;
    }
    MbReport *crawl = from_steps(dt, dx, n);
    mb_score(crawl, n, 1, 1000, MB_WIRED, 0, &score);
    expect_int(score.slow_count, 0, "micro gaps followed by faster movement are not slow pauses");
    expect_int(score.wired_long_gap_count, 0, "micro gaps are below the wired threshold");
    expect_int(score.stability, 10000, "micro gaps do not lower stability");
    expect_int(score.total, 10000, "micro gaps total");
    free(crawl);
    free(dt);
    free(dx);
}

/* 长间隔后大位移：空档超过 8 ms 时，空档之后的第一笔照样要看。 */
static void test_large_move_after_gap_over_8ms(void) {
    int count = 10001;
    int64_t *dt = (int64_t *)calloc((size_t)count, sizeof(int64_t));
    int32_t *dx = (int32_t *)calloc((size_t)count, sizeof(int32_t));
    for (int i = 0; i < count; i++) { dt[i] = 1000000; dx[i] = 13; }
    /* 13 ms 没有报告，下一笔带着这 13 ms 的位移一起到。 */
    dt[3000] = 13000000;
    dx[3000] = 169;
    MbReport *dropped = from_steps(dt, dx, count);
    MbScore score;
    mb_score(dropped, count, 1, 1000, MB_RADIO, 0, &score);
    expect_int(score.long_gap_large_count, 1, "13 ms gap then 13x move is one large move");
    expect_int(score.long_gap_large, 5000, "13 ms gap large score");
    expect_int(score.stability, 10000, "13 ms gap stability");
    expect_int(score.total, 7500, "13 ms gap total");
    free(dropped);
    /* 对照：同样 13 ms 的空档，之后位移照常，不算大位移。 */
    dx[3000] = 13;
    MbReport *plain = from_steps(dt, dx, count);
    mb_score(plain, count, 1, 1000, MB_RADIO, 0, &score);
    expect_int(score.long_gap_large_count, 0, "13 ms gap with a normal move is not a large move");
    expect_int(score.total, 10000, "13 ms gap with a normal move total");
    free(plain);
    free(dt);
    free(dx);
}

int main(void) {
    test_scores();
    test_stability_sample();
    test_large_move_after_gap_over_8ms();
    if (failures == 0) {
        printf("mb2 tests passed\n");
        return 0;
    }
    printf("%d failed\n", failures);
    return 1;
}
