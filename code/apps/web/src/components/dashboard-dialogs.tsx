import { DASHBOARD_NAME_MAX_LENGTH, type Dashboard } from '@iot-scada/shared';
import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function validateDashboardName(raw: string): { name: string } | { error: string } {
  const name = raw.trim();
  if (name.length === 0) {
    return { error: '请输入大屏名称' };
  }
  if (name.length > DASHBOARD_NAME_MAX_LENGTH) {
    return { error: `大屏名称不能超过 ${DASHBOARD_NAME_MAX_LENGTH} 个字符` };
  }
  return { name };
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      aria-label="关闭"
      onClick={onClose}
      className="rounded-md p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <X aria-hidden="true" className="size-4" />
    </button>
  );
}

interface CreateDashboardModalProps {
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}

export function CreateDashboardModal({
  isPending,
  error,
  onClose,
  onSubmit,
}: CreateDashboardModalProps) {
  const [name, setName] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const titleId = 'create-dashboard-title';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = validateDashboardName(name);
    if ('error' in parsed) {
      setValidationError(parsed.error);
      return;
    }
    setValidationError(null);
    onSubmit(parsed.name);
  };

  const displayError = validationError ?? error;

  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[420px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            新建大屏
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            创建空白的大屏后，即可在 12 列栅格中添加指标卡、趋势图、仪表盘与状态表。
          </p>
        </div>
        <CloseButton onClose={onClose} />
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="create-dashboard-name">大屏名称</Label>
          <Input
            id="create-dashboard-name"
            value={name}
            maxLength={DASHBOARD_NAME_MAX_LENGTH}
            placeholder="例如：进水泵房综合监控大屏"
            onChange={(event) => setName(event.target.value)}
            autoFocus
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
            {isPending ? '创建中…' : '创建大屏'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface RenameDashboardModalProps {
  dashboard: Dashboard;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}

export function RenameDashboardModal({
  dashboard,
  isPending,
  error,
  onClose,
  onSubmit,
}: RenameDashboardModalProps) {
  const [name, setName] = useState(dashboard.name);
  const [validationError, setValidationError] = useState<string | null>(null);
  const titleId = 'rename-dashboard-title';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = validateDashboardName(name);
    if ('error' in parsed) {
      setValidationError(parsed.error);
      return;
    }
    setValidationError(null);
    onSubmit(parsed.name);
  };

  const displayError = validationError ?? error;

  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[420px]">
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-lg font-semibold text-ink">
          重命名大屏
        </h2>
        <CloseButton onClose={onClose} />
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="rename-dashboard-name">大屏名称</Label>
          <Input
            id="rename-dashboard-name"
            value={name}
            maxLength={DASHBOARD_NAME_MAX_LENGTH}
            onChange={(event) => setName(event.target.value)}
            autoFocus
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

interface DeleteDashboardDialogProps {
  dashboard: Dashboard;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteDashboardDialog({
  dashboard,
  isPending,
  error,
  onClose,
  onConfirm,
}: DeleteDashboardDialogProps) {
  const titleId = 'delete-dashboard-title';
  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[420px]">
      <h2 id={titleId} className="text-base font-semibold text-ink">
        删除大屏「{dashboard.name}」？
      </h2>
      <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
        删除后，该大屏的面板布局与绑定配置将从当前 Workspace 移除，且不可恢复。内嵌的画布不受影响。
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
