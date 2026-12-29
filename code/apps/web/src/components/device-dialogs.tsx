import {
  DEVICE_DESCRIPTION_MAX_LENGTH,
  DEVICE_KEY_MAX_LENGTH,
  DEVICE_NAME_MAX_LENGTH,
  createDeviceSchema,
  updateDeviceSchema,
  type DeviceSummary,
} from '@iot-scada/shared';
import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface DeviceFormInput {
  name: string;
  key: string;
  description: string | null;
}

interface CreateDeviceModalProps {
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: DeviceFormInput) => void;
}

export function CreateDeviceModal({ isPending, error, onClose, onSubmit }: CreateDeviceModalProps) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = createDeviceSchema.safeParse({
      name,
      key,
      description: description.trim().length > 0 ? description : null,
    });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setValidationError(null);
    onSubmit({
      name: parsed.data.name,
      key: parsed.data.key,
      description: parsed.data.description ?? null,
    });
  };

  const displayError = validationError ?? error;

  return (
    <Modal titleId="create-device-title" onClose={onClose} className="max-w-[420px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="create-device-title" className="text-lg font-semibold text-ink">
            新建 Device
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            在当前 Gateway 下创建逻辑设备或工艺单元，用于分组管理相关 Tag。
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
          <Label htmlFor="create-device-name">Device 名称 *</Label>
          <Input
            id="create-device-name"
            value={name}
            maxLength={DEVICE_NAME_MAX_LENGTH}
            placeholder="例如：进水提升泵房"
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="create-device-key">Device Key *</Label>
          <Input
            id="create-device-key"
            value={key}
            maxLength={DEVICE_KEY_MAX_LENGTH}
            placeholder="例如：inlet_pump_house"
            className="font-mono text-xs"
            onChange={(event) => setKey(event.target.value)}
          />
          <p className="text-[11px] text-ink-muted">
            同网关内唯一，以小写字母开头，仅含小写字母、数字和下划线。
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="create-device-description">工艺说明（可选）</Label>
          <textarea
            id="create-device-description"
            value={description}
            maxLength={DEVICE_DESCRIPTION_MAX_LENGTH}
            rows={3}
            placeholder="进水流量、液位、1# 提升泵启停与状态"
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
            {isPending ? '创建中…' : '创建 Device'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface EditDeviceModalProps {
  device: DeviceSummary;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: DeviceFormInput) => void;
}

export function EditDeviceModal({
  device,
  isPending,
  error,
  onClose,
  onSubmit,
}: EditDeviceModalProps) {
  const [name, setName] = useState(device.name);
  const [key, setKey] = useState(device.key);
  const [description, setDescription] = useState(device.description ?? '');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = updateDeviceSchema.safeParse({
      name,
      key,
      description: description.trim().length > 0 ? description : null,
    });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setValidationError(null);
    onSubmit({
      name: parsed.data.name,
      key: parsed.data.key,
      description: parsed.data.description ?? null,
    });
  };

  const displayError = validationError ?? error;

  return (
    <Modal titleId="edit-device-title" onClose={onClose} className="max-w-[420px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="edit-device-title" className="text-lg font-semibold text-ink">
            编辑 Device
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            更新设备名称、Key 或工艺说明。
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
          <Label htmlFor="edit-device-name">Device 名称 *</Label>
          <Input
            id="edit-device-name"
            value={name}
            maxLength={DEVICE_NAME_MAX_LENGTH}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="edit-device-key">Device Key *</Label>
          <Input
            id="edit-device-key"
            value={key}
            maxLength={DEVICE_KEY_MAX_LENGTH}
            className="font-mono text-xs"
            onChange={(event) => setKey(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="edit-device-description">工艺说明（可选）</Label>
          <textarea
            id="edit-device-description"
            value={description}
            maxLength={DEVICE_DESCRIPTION_MAX_LENGTH}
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

interface DeleteDeviceDialogProps {
  device: DeviceSummary;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteDeviceDialog({
  device,
  isPending,
  error,
  onClose,
  onConfirm,
}: DeleteDeviceDialogProps) {
  return (
    <Modal titleId="delete-device-title" onClose={onClose} className="max-w-[420px]">
      <h2 id="delete-device-title" className="text-base font-semibold text-ink">
        删除「{device.name}」？
      </h2>
      <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
        删除该 Device 将同时级联清理其下属的 {device.tagCount} 个 Tag 点位。此操作不可撤销。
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
