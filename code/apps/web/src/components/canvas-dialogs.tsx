import { CANVAS_NAME_MAX_LENGTH, type Canvas } from '@iot-scada/shared';
import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export const ARTBOARD_MIN_SIZE = 160;
export const ARTBOARD_MAX_SIZE = 7680;
export const DEFAULT_ARTBOARD_WIDTH = 1920;
export const DEFAULT_ARTBOARD_HEIGHT = 1080;

export interface CreateCanvasInput {
  name: string;
  width: number;
  height: number;
}

function validateCanvasName(raw: string): { name: string } | { error: string } {
  const name = raw.trim();
  if (name.length === 0) {
    return { error: '请输入画布名称' };
  }
  if (name.length > CANVAS_NAME_MAX_LENGTH) {
    return { error: `画布名称不能超过 ${CANVAS_NAME_MAX_LENGTH} 个字符` };
  }
  return { name };
}

function parseArtboardDimension(raw: string, label: string): { value: number } | { error: string } {
  const value = Number(raw.trim());
  if (
    raw.trim().length === 0 ||
    !Number.isInteger(value) ||
    value < ARTBOARD_MIN_SIZE ||
    value > ARTBOARD_MAX_SIZE
  ) {
    return {
      error: `${label}需为 ${ARTBOARD_MIN_SIZE}–${ARTBOARD_MAX_SIZE} 之间的整数`,
    };
  }
  return { value };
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

interface CreateCanvasModalProps {
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: CreateCanvasInput) => void;
}

export function CreateCanvasModal({ isPending, error, onClose, onSubmit }: CreateCanvasModalProps) {
  const [name, setName] = useState('');
  const [widthText, setWidthText] = useState(String(DEFAULT_ARTBOARD_WIDTH));
  const [heightText, setHeightText] = useState(String(DEFAULT_ARTBOARD_HEIGHT));
  const [validationError, setValidationError] = useState<string | null>(null);
  const titleId = 'create-canvas-title';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedName = validateCanvasName(name);
    if ('error' in parsedName) {
      setValidationError(parsedName.error);
      return;
    }
    const parsedWidth = parseArtboardDimension(widthText, '逻辑画幅宽度');
    if ('error' in parsedWidth) {
      setValidationError(parsedWidth.error);
      return;
    }
    const parsedHeight = parseArtboardDimension(heightText, '逻辑画幅高度');
    if ('error' in parsedHeight) {
      setValidationError(parsedHeight.error);
      return;
    }
    setValidationError(null);
    onSubmit({ name: parsedName.name, width: parsedWidth.value, height: parsedHeight.value });
  };

  const displayError = validationError ?? error;

  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[440px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            新建画布
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            为新的 SCADA 画布命名，并设定逻辑画幅尺寸（默认 1920×1080）。
          </p>
        </div>
        <CloseButton onClose={onClose} />
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="create-canvas-name">画布名称</Label>
          <Input
            id="create-canvas-name"
            value={name}
            maxLength={CANVAS_NAME_MAX_LENGTH}
            placeholder="例如：进水提升泵站简图"
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="create-canvas-width">逻辑画幅宽度</Label>
            <Input
              id="create-canvas-width"
              type="number"
              inputMode="numeric"
              min={ARTBOARD_MIN_SIZE}
              max={ARTBOARD_MAX_SIZE}
              value={widthText}
              onChange={(event) => setWidthText(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="create-canvas-height">逻辑画幅高度</Label>
            <Input
              id="create-canvas-height"
              type="number"
              inputMode="numeric"
              min={ARTBOARD_MIN_SIZE}
              max={ARTBOARD_MAX_SIZE}
              value={heightText}
              onChange={(event) => setHeightText(event.target.value)}
            />
          </div>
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
            {isPending ? '创建中…' : '创建画布'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface RenameCanvasModalProps {
  canvas: Canvas;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}

export function RenameCanvasModal({
  canvas,
  isPending,
  error,
  onClose,
  onSubmit,
}: RenameCanvasModalProps) {
  const [name, setName] = useState(canvas.name);
  const [validationError, setValidationError] = useState<string | null>(null);
  const titleId = 'rename-canvas-title';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = validateCanvasName(name);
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
          重命名画布
        </h2>
        <CloseButton onClose={onClose} />
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="rename-canvas-name">画布名称</Label>
          <Input
            id="rename-canvas-name"
            value={name}
            maxLength={CANVAS_NAME_MAX_LENGTH}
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

interface DeleteCanvasDialogProps {
  canvas: Canvas;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteCanvasDialog({
  canvas,
  isPending,
  error,
  onClose,
  onConfirm,
}: DeleteCanvasDialogProps) {
  const titleId = 'delete-canvas-title';
  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[420px]">
      <h2 id={titleId} className="text-base font-semibold text-ink">
        删除画布「{canvas.name}」？
      </h2>
      <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
        删除后，该画布的元件、绑定与动效配置将从当前 Workspace 移除，且不可恢复。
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
