function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${formatDate(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatRelativeTime(value: string | null, nowMs: number = Date.now()): string {
  if (!value) {
    return '暂无数据';
  }
  const date = new Date(value);
  const diffSeconds = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
  if (diffSeconds < 60) {
    return `${diffSeconds} 秒前`;
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} 分钟前`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} 小时前`;
  }
  return formatDate(date);
}

export function formatShortClock(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatLastSeen(value: string | null, nowMs: number = Date.now()): string {
  if (!value) {
    return '从未上报';
  }
  const date = new Date(value);
  const diffSeconds = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
  const clock = formatTime(date);
  if (diffSeconds < 60) {
    return `${diffSeconds} 秒前 · ${clock}`;
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} 分钟前 · ${clock}`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} 小时前 · ${clock}`;
  }
  return `${formatDate(date)} · ${clock}`;
}
