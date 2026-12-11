#ifndef MB_CHART_H
#define MB_CHART_H
#include "mb2.h"
#include <stdint.h>
#include <stdio.h>
#define MB_CHART_BUCKETS 1800

typedef struct { double lo, hi, tlo, thi; int seen; } MbChartBucket;
typedef struct {
    MbChartBucket buckets[MB_CHART_BUCKETS];
    double path_x[MB_CHART_BUCKETS+1], path_y[MB_CHART_BUCKETS+1];
    int path_count;
    double min_x, max_x, min_y, max_y, max_gap, peak_time, duration;
} MbChart;
typedef struct { uintptr_t locked_device; int initialized; } MbCaptureIdentity;
typedef struct { double scale, center_x, center_y; } MbChartTransform;
int mb_chart_prepare(MbChart *out, const MbReport *reports, int count);
MbChartTransform mb_chart_transform(const MbChart *chart, double width, double height);
void mb_chart_point(MbChartTransform transform, double width, double height, double x, double y, double *px, double *py);
void mb_capture_freeze(MbCaptureIdentity *identity, uintptr_t selected);
int mb_capture_accepts(const MbCaptureIdentity *identity, uintptr_t incoming);
int mb_score_eligible(const MbCaptureIdentity *identity, int capturing, int require_stopped);
void mb_csv_header(FILE *file);
void mb_csv_row(FILE *file, const MbReport *report, const char *name, unsigned vid, unsigned pid, uintptr_t device);
#endif
