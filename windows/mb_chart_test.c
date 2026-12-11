#include "mb_chart.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#define EQ(a,b) assert(fabs((a)-(b)) < 0.0000001)
static MbChart chart;
static void path_tests(void) {
    MbReport r[]={{100,0,0,0,0},{200,-8,4,0,0},{300,12,-9,0,0},{400,-4,5,0,0}};
    assert(mb_chart_prepare(&chart,r,4)); assert(chart.path_count==5);
    EQ(chart.min_x,-8); EQ(chart.max_x,4); EQ(chart.min_y,-5); EQ(chart.max_y,4);
    EQ(chart.path_x[4],0); EQ(chart.path_y[4],0);
    MbChartTransform t=mb_chart_transform(&chart,800,400); double x1,y1,x2,y2,x3,y3;
    mb_chart_point(t,800,400,-8,-5,&x1,&y1); mb_chart_point(t,800,400,4,4,&x2,&y2);
    mb_chart_point(t,800,400,-7,-4,&x3,&y3); EQ(x3-x1,y1-y3);
    assert(x1>=0 && y1<=400 && x2<=800 && y2>=0);
    assert(mb_chart_prepare(&chart,NULL,0) && chart.path_count==0);
    assert(!mb_chart_prepare(&chart,NULL,1)); assert(!mb_chart_prepare(&chart,r,-1));
    MbReport zero[]={{0,0,0,0,0},{0,0,0,1,1}};
    assert(mb_chart_prepare(&chart,zero,2)); assert(chart.path_count==3); EQ(chart.max_gap,0);
    t=mb_chart_transform(&chart,800,400); assert(isfinite(t.scale) && t.scale>0);
    assert(mb_chart_prepare(&chart,zero,1)); assert(chart.path_count==2);
    zero[1].time_ns=-1; assert(!mb_chart_prepare(&chart,zero,2));
    zero[0].time_ns=2; zero[1].time_ns=1; assert(!mb_chart_prepare(&chart,zero,2));
}
static void boundary_test(void) {
    MbReport r[1800]={0};
    for (int i=0;i<1800;i++) r[i].time_ns=(int64_t)i*1000000;
    r[499].time_ns-=500000;
    assert(mb_chart_prepare(&chart,r,1800));
    EQ(chart.duration,1799); EQ(chart.max_gap,1.5); EQ(chart.peak_time,500);
    assert(chart.buckets[500].seen); EQ(chart.buckets[500].hi,1.5); EQ(chart.buckets[500].thi,500);
    assert(chart.buckets[1799].seen); EQ(chart.buckets[1799].thi,1799);
}
static void identity_tests(void) {
    MbCaptureIdentity id={0}; assert(!mb_score_eligible(&id,0,1)); assert(!mb_capture_accepts(&id,1));
    mb_capture_freeze(&id,123); uintptr_t later_selection=456;
    assert(mb_capture_accepts(&id,123)); assert(!mb_capture_accepts(&id,later_selection));
    assert(id.locked_device==123); assert(mb_score_eligible(&id,1,0)); assert(!mb_score_eligible(&id,1,1)); assert(mb_score_eligible(&id,0,1));
    mb_capture_freeze(&id,0); assert(mb_capture_accepts(&id,123) && mb_capture_accepts(&id,456));
    assert(!mb_score_eligible(&id,1,0) && !mb_score_eligible(&id,0,0) && !mb_score_eligible(&id,0,1));
    /* Diagnosis and export remain available with a mixed identity. */
    MbReport reports[]={{0,0,0,0,0},{125000,2,-3,1,5}}; MbEvent *events=NULL; int count=0;
    mb_diagnose(reports,2,1,8000,&events,&count); mb_events_free(events);
    FILE *f=fopen(".build/windows-fixture.csv","wb"); assert(f); mb_csv_header(f);
    mb_csv_row(f,&reports[0],"中文,\"鼠标\"",0,0,123);
    reports[1].time_ns=123456789012345LL; mb_csv_row(f,&reports[1],"中文,\"鼠标\"",42,77,456);
    assert(fclose(f)==0);
}
static void dense_case(MbReport *r,int n,int spike) {
    const int64_t origin=1000000000000LL, jump=9875000;
    for(int i=0;i<n;i++){r[i].time_ns=origin+(int64_t)i*125000+(i>=spike?jump:0);r[i].dx=(i%2)?1:-1;r[i].dy=0;}
    assert(mb_chart_prepare(&chart,r,n));
    double expected=(double)(r[spike].time_ns-origin)/1e6;
    EQ(chart.max_gap,10.0); EQ(chart.peak_time,expected);
    int b=(int)(expected/chart.duration*(MB_CHART_BUCKETS-1));
    assert(chart.buckets[b].seen); EQ(chart.buckets[b].hi,10.0); EQ(chart.buckets[b].thi,expected);
    assert(chart.path_count<=MB_CHART_BUCKETS+1);
    if(spike==n-1) { assert(b==MB_CHART_BUCKETS-1); EQ(chart.peak_time,chart.duration); }
}
int main(void) {
    path_tests(); boundary_test(); identity_tests();
    const int n=2000000; MbReport *r=calloc((size_t)n,sizeof(*r)); assert(r);
    clock_t start=clock(); dense_case(r,n,1112); dense_case(r,n,n-1);
    printf("chart and identity tests passed; two 2,000,000-report builds: %.3f CPU seconds\n",(double)(clock()-start)/CLOCKS_PER_SEC);
    free(r); return 0;
}
