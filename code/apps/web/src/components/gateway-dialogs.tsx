import {
  GATEWAY_DESCRIPTION_MAX_LENGTH,
  GATEWAY_NAME_MAX_LENGTH,
  createGatewaySchema,
  updateGatewaySchema,
  type GatewayConnectionCredentials,
  type GatewaySummary,
} from '@iot-scada/shared';
import { AlertTriangle, Check, Copy, KeyRound, RefreshCw, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { copyToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/utils';

interface CreateGatewayModalProps {
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: { name: string; description: string | null }) => void;
}

export function CreateGatewayModal({
  isPending,
  error,
  onClose,
  onSubmit,
}: CreateGatewayModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = createGatewaySchema.safeParse({
      name,
      description: description.trim().length > 0 ? description : null,
    });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setValidationError(null);
    onSubmit({ name: parsed.data.name, description: parsed.data.description ?? null });
  };

  const displayError = validationError ?? error;

  return (
    <Modal titleId="create-gateway-title" onClose={onClose} className="max-w-[420px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="create-gateway-title" className="text-lg font-semibold text-ink">
            新建 Gateway
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            创建后系统将自动生成 MQTT Username 与随机高熵密码，并同步写入 Mosquitto Dynamic
            Security。
          </p>
        </div>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="rounded-md p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="create-gateway-name">Gateway 名称 *</Label>
          <Input
            id="create-gateway-name"
            value={name}
            maxLength={GATEWAY_NAME_MAX_LENGTH}
            placeholder="例如：三期加药间网关"
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="create-gateway-description">位置 / 备注（可选）</Label>
          <textarea
            id="create-gateway-description"
            value={description}
            maxLength={GATEWAY_DESCRIPTION_MAX_LENGTH}
            rows={3}
            placeholder="加药间 1 号电控柜 4G DTU"
            onChange={(event) => setDescription(event.target.value)}
            className="w-full resize-none rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="rounded-lg border border-line bg-subtle p-3">
          <p className="text-xs font-medium text-ink">默认权限范围</p>
          <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-ink-secondary">
            <li>• 可发布：telemetry、status (LWT)、cmd/ack</li>
            <li>• 可订阅：cmd（仅限本网关 Topic）</li>
            <li>• 双向默认拒绝跨 Workspace 访问</li>
          </ul>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>密码仅在创建成功后明文展示一次，关闭弹窗后不可再查回。</span>
        </div>

        {displayError ? (
          <p role="alert" className="text-xs text-danger">
            {displayError}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            取消
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? '创建中…' : '创建并生成凭证'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface EditGatewayModalProps {
  gateway: GatewaySummary;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: { name: string; description: string | null }) => void;
}

export function EditGatewayModal({
  gateway,
  isPending,
  error,
  onClose,
  onSubmit,
}: EditGatewayModalProps) {
  const [name, setName] = useState(gateway.name);
  const [description, setDescription] = useState(gateway.description ?? '');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = updateGatewaySchema.safeParse({
      name,
      description: description.trim().length > 0 ? description : null,
    });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setValidationError(null);
    onSubmit({ name: parsed.data.name, description: parsed.data.description ?? null });
  };

  const displayError = validationError ?? error;

  return (
    <Modal titleId="edit-gateway-title" onClose={onClose} className="max-w-[420px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="edit-gateway-title" className="text-lg font-semibold text-ink">
            编辑 Gateway
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            修改名称与备注不会中断当前在线连接或影响已有凭证。
          </p>
        </div>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="rounded-md p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="edit-gateway-name">Gateway 名称 *</Label>
          <Input
            id="edit-gateway-name"
            value={name}
            maxLength={GATEWAY_NAME_MAX_LENGTH}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="edit-gateway-description">位置 / 备注（可选）</Label>
          <textarea
            id="edit-gateway-description"
            value={description}
            maxLength={GATEWAY_DESCRIPTION_MAX_LENGTH}
            rows={3}
            onChange={(event) => setDescription(event.target.value)}
            className="w-full resize-none rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {displayError ? (
          <p role="alert" className="text-xs text-danger">
            {displayError}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            取消
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? '保存中…' : '保存'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CredentialsDialogProps {
  mode: 'create' | 'rotate';
  gateway: GatewaySummary;
  credentials: GatewayConnectionCredentials;
  onClose: () => void;
}

export function CredentialsDialog({ mode, gateway, credentials, onClose }: CredentialsDialogProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const handleCopy = async (key: string, value: string) => {
    try {
      await copyToClipboard(value);
      setCopiedKey(key);
      setCopyError(null);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setCopyError('复制失败，请手动选中文本复制。');
    }
  };

  const jsonSnippet = JSON.stringify(
    {
      host: credentials.host,
      port: credentials.port,
      clientId: credentials.clientId,
      username: credentials.username,
      password: credentials.password,
      topics: credentials.topics,
    },
    null,
    2,
  );

  const topicRows = [
    {
      key: 'topic-telemetry',
      method: 'PUB',
      badgeClass: 'bg-success/15 text-success',
      label: '遥测上报',
      value: credentials.topics.telemetry,
      ariaLabel: '复制遥测上报 Topic',
    },
    {
      key: 'topic-status',
      method: 'PUB',
      badgeClass: 'bg-warning/15 text-warning',
      label: '在线/LWT',
      value: credentials.topics.status,
      ariaLabel: '复制在线状态 Topic',
    },
    {
      key: 'topic-cmd',
      method: 'SUB',
      badgeClass: 'bg-brand-soft text-brand-soft-foreground',
      label: '下行指令',
      value: credentials.topics.cmd,
      ariaLabel: '复制下行指令 Topic',
    },
    {
      key: 'topic-cmd-ack',
      method: 'PUB',
      badgeClass: 'bg-subtle text-ink-secondary',
      label: '指令回执',
      value: credentials.topics.cmdAck,
      ariaLabel: '复制指令回执 Topic',
    },
  ] as const;

  const renderCopyIcon = (key: string) =>
    copiedKey === key ? (
      <Check aria-hidden="true" className="size-3.5 text-success" />
    ) : (
      <Copy aria-hidden="true" className="size-3.5" />
    );

  return (
    <Modal titleId="gateway-credentials-title" onClose={onClose} className="max-w-[580px]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success/15 text-success">
            <KeyRound aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h2 id="gateway-credentials-title" className="text-lg font-semibold text-ink">
              {mode === 'rotate' ? 'Gateway 密码已轮换' : 'Gateway 凭证已生成'}
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {gateway.name} · 仅在创建或轮换后展示这一次
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="rounded-md p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          请立即复制并妥善保存 MQTT
          密码。关闭此弹窗后，平台数据库仅保留哈希状态，无法再次查看明文密码；如遗失请点击「轮换」。
        </span>
      </div>

      <div className="mt-4 space-y-2.5">
        <h3 className="text-xs font-semibold text-ink">连接参数</h3>
        <div className="grid grid-cols-2 gap-2.5">
          {[
            {
              key: 'host',
              label: 'Broker 地址',
              value: credentials.host,
              aria: '复制 Broker 地址',
            },
            {
              key: 'port',
              label: '端口 (MQTT TCP)',
              value: String(credentials.port),
              aria: '复制端口',
            },
            {
              key: 'clientId',
              label: 'Client ID',
              value: credentials.clientId,
              aria: '复制 Client ID',
            },
            {
              key: 'username',
              label: 'Username',
              value: credentials.username,
              aria: '复制 Username',
            },
          ].map((field) => (
            <div key={field.key} className="space-y-1">
              <span className="text-[11px] font-medium text-ink-secondary">{field.label}</span>
              <div className="flex items-center justify-between gap-2 rounded-md border border-line bg-subtle px-2.5 py-2">
                <code className="truncate font-mono text-xs text-ink">{field.value}</code>
                <button
                  type="button"
                  aria-label={field.aria}
                  onClick={() => void handleCopy(field.key, field.value)}
                  className="shrink-0 rounded p-0.5 text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {renderCopyIcon(field.key)}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1 pt-1">
          <span className="text-[11px] font-medium text-brand-soft-foreground">
            一次性 Password（请立即复制）
          </span>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-brand/40 bg-brand-soft px-3 py-2.5">
            <code
              data-testid="one-time-password"
              className="truncate font-mono text-xs font-semibold text-ink"
            >
              {credentials.password}
            </code>
            <Button
              type="button"
              size="sm"
              className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
              onClick={() => void handleCopy('password', credentials.password)}
            >
              {copiedKey === 'password' ? (
                <>
                  <Check aria-hidden="true" className="size-3.5" />
                  已复制
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="size-3.5" />
                  复制密码
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <h3 className="text-xs font-semibold text-ink">专属 MQTT Topics（双向默认拒绝隔离）</h3>
        <div className="divide-y divide-line rounded-lg border border-line bg-surface">
          {topicRows.map((row) => (
            <div key={row.key} className="flex items-center gap-2.5 px-3 py-2">
              <span
                className={cn(
                  'inline-flex w-10 shrink-0 items-center justify-center rounded-full py-0.5 text-[10px] font-semibold',
                  row.badgeClass,
                )}
              >
                {row.method}
              </span>
              <span className="w-16 shrink-0 text-xs text-ink-secondary">{row.label}</span>
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink">
                {row.value}
              </code>
              <button
                type="button"
                aria-label={row.ariaLabel}
                onClick={() => void handleCopy(row.key, row.value)}
                className="shrink-0 rounded p-1 text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {renderCopyIcon(row.key)}
              </button>
            </div>
          ))}
        </div>
      </div>

      {copyError ? (
        <p role="alert" className="mt-3 text-xs text-danger">
          {copyError}
        </p>
      ) : null}

      <div className="mt-5 flex items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          className="gap-1.5"
          onClick={() => void handleCopy('json', jsonSnippet)}
        >
          {renderCopyIcon('json')}
          {copiedKey === 'json' ? '已复制 JSON' : '复制连接配置 JSON'}
        </Button>
        <Button type="button" onClick={onClose}>
          我已保存，关闭
        </Button>
      </div>
    </Modal>
  );
}

interface RotateGatewayDialogProps {
  gateway: GatewaySummary;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function RotateGatewayDialog({
  gateway,
  isPending,
  error,
  onClose,
  onConfirm,
}: RotateGatewayDialogProps) {
  return (
    <Modal titleId="rotate-gateway-title" onClose={onClose} className="max-w-[440px]">
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-danger-soft text-danger-soft-foreground">
          <RefreshCw aria-hidden="true" className="size-4" />
        </div>
        <h2 id="rotate-gateway-title" className="text-base font-semibold text-ink">
          确认轮换「{gateway.name}」密码？
        </h2>
      </div>

      <div className="mt-4 rounded-lg border border-danger/25 bg-danger-soft p-3.5 text-xs leading-relaxed text-danger-soft-foreground">
        <ul className="space-y-1.5">
          <li>• 旧 MQTT 密码将立即失效，不可撤销。</li>
          <li>• Mosquitto 将立即断开当前在线连接（踢线），需使用新密码重新接入。</li>
          <li>• 新密码将在下一步明文展示一次。</li>
        </ul>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-xs text-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex items-center justify-end gap-2.5">
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          取消
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="gap-1.5"
          disabled={isPending}
          onClick={onConfirm}
        >
          <RefreshCw aria-hidden="true" className="size-3.5" />
          {isPending ? '轮换中…' : '确认轮换并断开旧连接'}
        </Button>
      </div>
    </Modal>
  );
}

interface DeleteGatewayDialogProps {
  gateway: GatewaySummary;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteGatewayDialog({
  gateway,
  isPending,
  error,
  onClose,
  onConfirm,
}: DeleteGatewayDialogProps) {
  return (
    <Modal titleId="delete-gateway-title" onClose={onClose} className="max-w-[420px]">
      <h2 id="delete-gateway-title" className="text-base font-semibold text-ink">
        删除「{gateway.name}」？
      </h2>
      <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
        删除后将立即断开当前在线连接，移除 Mosquitto 客户端与 ACL
        角色，并清理数据库记录。此操作不可撤销。
      </p>

      {error ? (
        <p role="alert" className="mt-3 text-xs text-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex items-center justify-end gap-2.5">
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          取消
        </Button>
        <Button type="button" variant="destructive" disabled={isPending} onClick={onConfirm}>
          {isPending ? '删除中…' : '确认删除'}
        </Button>
      </div>
    </Modal>
  );
}
