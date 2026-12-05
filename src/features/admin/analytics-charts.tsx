import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ReactNode } from "react";
import type {
  AdminAnalyticsDailyPoint,
  AdminAnalyticsData,
  AdminAnalyticsHourPoint,
  AdminAnalyticsStatusCounts,
  AdminAnalyticsWeekdayPoint,
} from "@/server/services/admin-analytics";

const AXIS_TICK = { fill: "#5d6572", fontSize: 12 } as const;
const AXIS_LINE = { stroke: "#c8ced8" } as const;
const GRID_STROKE = "#e6e9ee";
const TOOLTIP_STYLE = {
  border: "1px solid #dde1e7",
  borderRadius: 6,
  background: "#ffffff",
  boxShadow: "0 12px 28px -18px rgb(17 24 39 / 45%)",
  color: "#20242b",
  fontSize: 12,
} as const;

const WEEKDAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

const STATUS_ROWS: Array<{
  key: keyof AdminAnalyticsStatusCounts;
  label: string;
  color: string;
}> = [
  { key: "CONFIRMED", label: "Подтверждены", color: "#315b3b" },
  { key: "PENDING", label: "Ожидают", color: "#9a742f" },
  { key: "COMPLETED", label: "Завершены", color: "#5c6675" },
  { key: "CANCELLED", label: "Отменены", color: "#9d3730" },
  { key: "NO_SHOW", label: "Неявки", color: "#6d3f57" },
];

function formatShortDate(value: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function formatLongDate(value: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function ChartCard({
  title,
  hint,
  description,
  summary,
  className,
  children,
}: {
  title: string;
  hint: string;
  description: string;
  summary: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`panel p-4 sm:p-5 ${className ?? ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-xl">{title}</h2>
        <span className="text-xs text-secondary">{hint}</span>
      </div>
      <p className="mt-1 text-xs text-secondary">{description}</p>
      <p className="sr-only">{summary}</p>
      <div className="mt-4 h-64 w-full sm:h-72">{children}</div>
    </section>
  );
}

function DailyBookingsChart({ daily }: { daily: AdminAnalyticsDailyPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={daily}
        margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="date"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={AXIS_LINE}
          minTickGap={24}
          tickFormatter={formatShortDate}
        />
        <YAxis
          allowDecimals={false}
          width={36}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          labelFormatter={(label) => formatLongDate(String(label))}
        />
        <Legend wrapperStyle={{ fontSize: 12, color: "#5d6572" }} />
        <Area
          type="monotone"
          dataKey="total"
          name="Всего"
          stroke="#7d6339"
          strokeWidth={2}
          fill="#c6ad83"
          fillOpacity={0.22}
        />
        <Area
          type="monotone"
          dataKey="confirmed"
          name="Подтверждено"
          stroke="#315b3b"
          strokeWidth={2}
          fill="#315b3b"
          fillOpacity={0.1}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function WeekdayBookingsChart({
  weekdays,
}: {
  weekdays: AdminAnalyticsWeekdayPoint[];
}) {
  const data = weekdays.map((point) => ({
    ...point,
    label: WEEKDAY_LABELS[point.weekday] ?? String(point.weekday),
  }));

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="label"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={AXIS_LINE}
        />
        <YAxis
          allowDecimals={false}
          width={36}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip contentStyle={TOOLTIP_STYLE} />
        <Bar
          dataKey="total"
          name="Бронирования"
          fill="#7d6339"
          radius={[3, 3, 0, 0]}
          maxBarSize={48}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function HourlyBookingsChart({ hours }: { hours: AdminAnalyticsHourPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={hours} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="hour"
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={AXIS_LINE}
          interval={2}
          tickFormatter={(value) => String(value).padStart(2, "0")}
        />
        <YAxis
          allowDecimals={false}
          width={36}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          labelFormatter={(label) =>
            `${String(label).padStart(2, "0")}:00–${String(label).padStart(2, "0")}:59`
          }
        />
        <Bar
          dataKey="total"
          name="Бронирования"
          fill="#7d6339"
          radius={[3, 3, 0, 0]}
          maxBarSize={24}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function StatusDistributionChart({
  statusCounts,
}: {
  statusCounts: AdminAnalyticsStatusCounts;
}) {
  const data = STATUS_ROWS.map((row) => ({
    key: row.key,
    label: row.label,
    color: row.color,
    count: statusCounts[row.key],
  }));

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
        barCategoryGap={12}
      >
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} horizontal={false} />
        <XAxis
          type="number"
          allowDecimals={false}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={AXIS_LINE}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={104}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip contentStyle={TOOLTIP_STYLE} />
        <Bar dataKey="count" name="Бронирования" radius={[0, 3, 3, 0]} maxBarSize={24}>
          {data.map((row) => (
            <Cell key={row.key} fill={row.color} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function AnalyticsCharts({ data }: { data: AdminAnalyticsData }) {
  const totalWeekday = data.weekdays.reduce((sum, point) => sum + point.total, 0);
  const busiestWeekday = data.weekdays.reduce(
    (best, point) => (point.total > best.total ? point : best),
    data.weekdays[0] ?? { weekday: 0, total: 0 },
  );
  const busiestHour = data.hours.reduce(
    (best, point) => (point.total > best.total ? point : best),
    data.hours[0] ?? { hour: 0, total: 0 },
  );

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <ChartCard
        className="xl:col-span-2"
        title="Динамика бронирований"
        hint={`${data.days} дн.`}
        description="Бронирования сгруппированы по локальной дате визита в часовом поясе ресторана. Границы периода полуоткрытые: бронь ровно в полночь учитывается один раз."
        summary={`Всего ${data.totals.bookings} бронирований за период. На графике ежедневное число всех и подтверждённых броней.`}
      >
        <DailyBookingsChart daily={data.daily} />
      </ChartCard>

      <ChartCard
        title="По дням недели"
        hint={`${totalWeekday} броней`}
        description="Локальный день недели начала визита. Показывает, какие дни недели стабильно загружены."
        summary={`Больше всего броней приходится на ${WEEKDAY_LABELS[busiestWeekday.weekday]} — ${busiestWeekday.total}.`}
      >
        <WeekdayBookingsChart weekdays={data.weekdays} />
      </ChartCard>

      <ChartCard
        title="По часам"
        hint="местное время"
        description="Локальный час начала визита. Помогает планировать смены и загрузку кухни."
        summary={`Пиковый час — ${String(busiestHour.hour).padStart(2, "0")}:00, ${busiestHour.total} броней.`}
      >
        <HourlyBookingsChart hours={data.hours} />
      </ChartCard>

      <ChartCard
        className="xl:col-span-2"
        title="Статусы бронирований"
        hint="текущие статусы"
        description="Статусы на момент запроса. Просроченные ожидания уже переведены в «Отменены» и не считаются активными."
        summary={`Подтверждено ${data.statusCounts.CONFIRMED}, ожидает ${data.statusCounts.PENDING}, отменено ${data.statusCounts.CANCELLED}, завершено ${data.statusCounts.COMPLETED}, неявок ${data.statusCounts.NO_SHOW}.`}
      >
        <StatusDistributionChart statusCounts={data.statusCounts} />
      </ChartCard>
    </div>
  );
}
