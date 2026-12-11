#include "mb_chart.h"
#include <inttypes.h>
#include <math.h>
#include <string.h>

int mb_chart_prepare(MbChart *out, const MbReport *r, int n) {
    if (!out) return 0;
    memset(out,0,sizeof(*out));
    if(n<0 || (n>0 && !r)) return 0;
    if(!n) return 1;
    for(int i=0;i<n;i++) if(r[i].time_ns < 0 || (i && r[i].time_ns < r[i-1].time_ns)) return 0;
    int64_t start=r[0].time_ns;
    out->duration=(double)(r[n-1].time_ns-start)/1000000.0;
    double x=0,y=0; int stride=1+(n-1)/MB_CHART_BUCKETS;
    out->path_x[0]=0; out->path_y[0]=0; out->path_count=1;
    for(int i=0;i<n;i++) {
        x+=r[i].dx; y+=r[i].dy;
        out->min_x=fmin(out->min_x,x); out->max_x=fmax(out->max_x,x);
        out->min_y=fmin(out->min_y,y); out->max_y=fmax(out->max_y,y);
        if (((i+1)%stride==0 || i==n-1) && out->path_count<MB_CHART_BUCKETS+1) {
            out->path_x[out->path_count]=x; out->path_y[out->path_count++]=y;
        }
        if(!i) continue;
        double t=(double)(r[i].time_ns-start)/1000000.0, gap=(double)(r[i].time_ns-r[i-1].time_ns)/1000000.0;
        int b=out->duration>0?(int)(t/out->duration*(MB_CHART_BUCKETS-1)):0;
        if(b<0)b=0; if(b>=MB_CHART_BUCKETS)b=MB_CHART_BUCKETS-1;
        MbChartBucket *p=&out->buckets[b];
        if(!p->seen || gap<p->lo){p->lo=gap;p->tlo=t;}
        if(!p->seen || gap>p->hi){p->hi=gap;p->thi=t;}
        p->seen=1;
        if(gap>out->max_gap){out->max_gap=gap;out->peak_time=t;}
    }
    return 1;
}
MbChartTransform mb_chart_transform(const MbChart *c, double w, double h) {
    MbChartTransform t={0,0,0}; if(!c || w<=0 || h<=0) return t;
    t.scale=fmin(w/fmax(1,c->max_x-c->min_x),h/fmax(1,c->max_y-c->min_y))*0.9;
    t.center_x=(c->min_x+c->max_x)/2; t.center_y=(c->min_y+c->max_y)/2; return t;
}
void mb_chart_point(MbChartTransform t,double w,double h,double x,double y,double *px,double *py) {
    if(px)*px=w/2+(x-t.center_x)*t.scale;
    if(py)*py=h/2-(y-t.center_y)*t.scale;
}
void mb_capture_freeze(MbCaptureIdentity *id,uintptr_t selected) { id->locked_device=selected; id->initialized=1; }
int mb_capture_accepts(const MbCaptureIdentity *id,uintptr_t incoming) { return id && id->initialized && (!id->locked_device || id->locked_device==incoming); }
int mb_score_eligible(const MbCaptureIdentity *id,int capturing,int require_stopped) { return id && id->initialized && id->locked_device && (!require_stopped || !capturing); }
static void field(FILE *f,const char *s) { fputc('"',f); for (;s && *s;s++) { if(*s=='"')fputc('"',f);fputc(*s,f); } fputc('"',f); }
void mb_csv_header(FILE *f) { fputs("time_ns,dx,dy,wheel,buttons,device_name,vendor_id,product_id,transport,device_key\n",f); }
void mb_csv_row(FILE *f,const MbReport *r,const char *name,unsigned vid,unsigned pid,uintptr_t dev) {
    fprintf(f,"%lld,%d,%d,%d,%u,",(long long)r->time_ns,r->dx,r->dy,r->wheel,(unsigned)r->buttons);
    field(f,name); fprintf(f,",%u,%u,",vid,pid); field(f,"未知"); fprintf(f,",0x%" PRIxPTR "\n",dev);
}
