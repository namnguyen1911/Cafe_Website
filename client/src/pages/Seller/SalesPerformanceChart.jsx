import { useEffect, useMemo, useRef, useState } from 'react';
import ReactECharts from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { AxisPointerComponent, DataZoomComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { alignBuckets, bucketChange, bucketsToCsv } from './salesPerformanceData';

echarts.use([BarChart, LineChart, AxisPointerComponent, DataZoomComponent, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

const motionQuery = '(prefers-reduced-motion: reduce)';
const percentage = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const control = 'rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50';
const currentLabel = 'Selected period';
const previousLabel = 'Previous period';
const zoomSliderId = 'order-value-zoom-slider';

function download(url, filename) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
}

export default function SalesPerformanceChart({ report, money }) {
  const { salesPerformance, timezone, granularity, periods, summary, comparison } = report;
  const chart = useRef(null);
  const [style, setStyle] = useState('area');
  const [showPrevious, setShowPrevious] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia(motionQuery).matches);
  const buckets = useMemo(() => alignBuckets(salesPerformance), [salesPerformance]);
  const hasPrevious = Boolean(periods.previous);
  const periodChange = comparison.totalOrderValue;
  const fullDate = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone, year: 'numeric', month: 'short', day: 'numeric',
    ...(granularity === 'hour' ? { hour: 'numeric', timeZoneName: 'short' } : {}),
  });
  const tick = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    ...(granularity === 'hour' ? { hour: 'numeric', timeZoneName: 'short' }
      : granularity === 'year' ? { year: 'numeric' }
        : granularity === 'month' ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' }),
  });
  const format = (formatter, row) => formatter.format(new Date(row.bucket_at));
  const describe = (position) => {
    const bucket = buckets[position];
    if (!bucket) return [];
    const detail = (name, row) => row ? `${name}: ${format(fullDate, row)} | ${money(row.value)}` : `${name}: No matching bucket`;
    const result = [detail(currentLabel, bucket.current)];
    if (hasPrevious && showPrevious) {
      result.push(detail(previousLabel, bucket.previous));
      const change = bucketChange(bucket.current, bucket.previous);
      if (change) result.push(`Change: ${change.difference < 0 ? '-' : change.difference > 0 ? '+' : ''}${money(Math.abs(change.difference))} | ${change.percent === null ? 'Percentage unavailable (previous value is zero)' : percentage.format(change.percent) + '%'}`);
    }
    return result;
  };

  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    const update = (event) => setReducedMotion(event.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const series = (period, name, color) => ({
    id: period, name, type: style === 'area' ? 'line' : 'bar',
    data: buckets.map((bucket) => bucket[period] ? Number(bucket[period].value) : null),
    itemStyle: { color, borderRadius: style === 'bar' ? [5, 5, 0, 0] : 0 },
    emphasis: { focus: 'series', scale: true },
    ...(style === 'area' ? {
      showSymbol: buckets.length === 1, symbol: 'circle', symbolSize: 8, connectNulls: false,
      lineStyle: { width: 2, type: period === 'previous' ? 'dashed' : 'solid' },
      areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: period === 'current' ? '#10b98155' : '#78716c36' },
        { offset: 1, color: '#ffffff00' },
      ]) },
    } : { barMaxWidth: 34 }),
  });
  const options = {
    animation: !reducedMotion, animationDuration: 280, animationDurationUpdate: 180,
    grid: { left: 8, right: 16, top: hasPrevious ? 38 : 16, bottom: 96, containLabel: true },
    legend: hasPrevious ? { top: 0, data: [currentLabel, previousLabel], selectedMode: 'multiple', selected: {
      [currentLabel]: true, [previousLabel]: showPrevious,
    } } : undefined,
    xAxis: { type: 'category', data: buckets.map((_, i) => String(i)), boundaryGap: true, axisTick: { show: false },
      axisLabel: { hideOverlap: true, fontSize: 11, margin: 8, formatter: (key) => {
        const bucket = buckets[Number(key)];
        return bucket?.current ? format(tick, bucket.current) : bucket?.previous ? 'Prev: ' + format(tick, bucket.previous) : '';
      } } },
    yAxis: { type: 'value', min: 0, splitNumber: 4, axisLabel: { formatter: money }, splitLine: { lineStyle: { color: '#e7e5e4' } } },
    tooltip: { trigger: 'axis', triggerOn: 'mousemove|click', confine: true, renderMode: 'richText',
      axisPointer: { type: 'line', lineStyle: { color: '#78716c', type: 'dashed' } },
      formatter: (params) => describe(Number(params[0]?.axisValue)).join('\n') },
    dataZoom: buckets.length > 1 ? [
      { type: 'inside', xAxisIndex: 0, filterMode: 'none', zoomOnMouseWheel: 'ctrl', moveOnMouseMove: true },
      { id: zoomSliderId, type: 'slider', xAxisIndex: 0, filterMode: 'none', bottom: 2, height: 20, showDetail: false, fillerColor: '#10b98122' },
    ] : [],
    series: [series('current', currentLabel, '#047857'), ...(hasPrevious ? [series('previous', previousLabel, '#78716c')] : [])],
  };
  const instance = () => chart.current?.getEchartsInstance();
  function exportCsv() {
    const url = URL.createObjectURL(new Blob([bucketsToCsv(buckets, timezone)], { type: 'text/csv;charset=utf-8' }));
    download(url, 'order-value.csv');
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const hasData = buckets.length > 0 && Object.values(summary).some((value) => value.totalOrders > 0);

  return <section className="min-w-0 rounded-xl border border-stone-200 bg-white p-4 shadow-sm md:p-5">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="font-semibold">Order value over time</h1>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-900">{money(summary.current.totalOrderValue)}</p>
        <p className="text-sm text-stone-600">Total order value{report.partial ? ' - In progress' : ''}</p>
        {periodChange && <p className={periodChange.percentageChange > 0 ? 'text-sm text-emerald-800' : periodChange.percentageChange < 0 ? 'text-sm text-red-700' : 'text-sm text-stone-600'}>
          {periodChange.isNew ? 'New' : periodChange.percentageChange === null ? 'N/A' : percentage.format(periodChange.percentageChange) + '%'} vs previous period
        </p>}
      </div>
      {hasData && <div className="flex flex-wrap gap-2" aria-label="Chart controls">
        {['area', 'bar'].map((type) => <button type="button" key={type} className={control + (style === type ? ' !border-emerald-700 !bg-emerald-50 text-emerald-900' : '')}
          aria-pressed={style === type} onClick={() => setStyle(type)}>{type === 'area' ? 'Area' : 'Bars'}</button>)}
        <button type="button" className={control} disabled={buckets.length < 2}
          onClick={() => instance()?.dispatchAction({ type: 'dataZoom', dataZoomId: zoomSliderId, start: 0, end: 100 })}>Reset zoom</button>
        <button type="button" className={control} onClick={() => {
          const url = instance()?.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
          if (url) download(url, 'order-value.png');
        }}>Download PNG</button>
        <button type="button" className={control} onClick={exportCsv}>Download CSV</button>
      </div>}
    </div>
    {!hasData ? <p className="py-8 text-sm text-stone-600">No order records in these periods.</p> : <>
      <div role="img" aria-label="Order value chart">
        <ReactECharts ref={chart} echarts={echarts} option={options} replaceMerge={['series']}
          style={{ height: 'clamp(300px, 38vw, 430px)', width: '100%' }}
          onEvents={{ legendselectchanged: (event) => {
            if (event.name === previousLabel) setShowPrevious(event.selected[previousLabel]);
            else instance()?.dispatchAction({ type: 'legendSelect', name: currentLabel });
          } }} />
      </div>
    </>}
  </section>;
}
