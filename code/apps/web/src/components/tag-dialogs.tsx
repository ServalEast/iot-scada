import {
  TAG_KEY_MAX_LENGTH,
  TAG_NAME_MAX_LENGTH,
  TAG_UNIT_MAX_LENGTH,
  createTagSchema,
  updateTagSchema,
  type CreateTagInput,
  type TagAccessMode,
  type TagDataType,
  type TagSummary,
} from '@iot-scada/shared';
import { ChevronDown, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function parseOptionalNumber(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : 'invalid';
}

interface TagModalProps {
  mode: 'create' | 'edit';
  initialTag?: TagSummary;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: CreateTagInput) => void;
}

export function TagFormModal({
  mode,
  initialTag,
  isPending,
  error,
  onClose,
  onSubmit,
}: TagModalProps) {
  const [key, setKey] = useState(initialTag?.key ?? '');
  const [name, setName] = useState(initialTag?.name ?? '');
  const [dataType, setDataType] = useState<TagDataType>(initialTag?.dataType ?? 'number');
  const [accessMode, setAccessMode] = useState<TagAccessMode>(initialTag?.accessMode ?? 'ro');
  const [unit, setUnit] = useState(initialTag?.unit ?? '');
  const [minText, setMinText] = useState(
    initialTag?.min !== null && initialTag?.min !== undefined ? String(initialTag.min) : '',
  );
  const [maxText, setMaxText] = useState(
    initialTag?.max !== null && initialTag?.max !== undefined ? String(initialTag.max) : '',
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const isNumeric = dataType === 'number';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    let min: number | null = null;
    let max: number | null = null;
    if (isNumeric) {
      const parsedMin = parseOptionalNumber(minText);
      if (parsedMin === 'invalid') {
        setValidationError('最小值必须为有效数字');
        return;
      }
      const parsedMax = parseOptionalNumber(maxText);
      if (parsedMax === 'invalid') {
        setValidationError('最大值必须为有效数字');
        return;
      }
      min = parsedMin;
      max = parsedMax;
    }

    const schema = mode === 'create' ? createTagSchema : updateTagSchema;
    const parsed = schema.safeParse({
      key,
      name,
      dataType,
      accessMode,
      unit: unit.trim().length > 0 ? unit : null,
      min,
      max,
    });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setValidationError(null);
    onSubmit(parsed.data);
  };

  const displayError = validationError ?? error;
  const titleId = mode === 'create' ? 'create-tag-title' : 'edit-tag-title';
  const idPrefix = mode === 'create' ? 'create-tag' : 'edit-tag';

  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[460px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            {mode === 'create' ? '新建 Tag' : '编辑 Tag'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
            Tag Key 需在所属 Gateway 的遥测命名空间内全局唯一。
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-name`}>显示名 *</Label>
            <Input
              id={`${idPrefix}-name`}
              value={name}
              maxLength={TAG_NAME_MAX_LENGTH}
              placeholder="例如：进水流量"
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-key`}>Tag Key *</Label>
            <Input
              id={`${idPrefix}-key`}
              value={key}
              maxLength={TAG_KEY_MAX_LENGTH}
              placeholder="例如：inlet_flow"
              className="font-mono text-xs"
              onChange={(event) => setKey(event.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-data-type`}>数据类型 *</Label>
            <div className="relative">
              <select
                id={`${idPrefix}-data-type`}
                value={dataType}
                onChange={(event) => {
                  const nextType = event.target.value as TagDataType;
                  setDataType(nextType);
                  if (nextType !== 'number') {
                    setMinText('');
                    setMaxText('');
                  }
                }}
                className="h-10 w-full appearance-none rounded-lg border border-line bg-surface pl-3 pr-8 text-[13px] text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
              >
                <option value="number">number（数值）</option>
                <option value="boolean">boolean（布尔）</option>
                <option value="string">string（文本）</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-access-mode`}>读写权限 *</Label>
            <div className="relative">
              <select
                id={`${idPrefix}-access-mode`}
                value={accessMode}
                onChange={(event) => setAccessMode(event.target.value as TagAccessMode)}
                className="h-10 w-full appearance-none rounded-lg border border-line bg-surface pl-3 pr-8 text-[13px] text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
              >
                <option value="ro">ro（只读）</option>
                <option value="rw">rw（可写控制）</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
              />
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-unit`}>单位（可选）</Label>
          <Input
            id={`${idPrefix}-unit`}
            value={unit}
            maxLength={TAG_UNIT_MAX_LENGTH}
            placeholder="例如：m³/h、mg/L、Hz"
            onChange={(event) => setUnit(event.target.value)}
          />
        </div>

        {isNumeric ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-min`}>最小值 min（可选）</Label>
              <Input
                id={`${idPrefix}-min`}
                type="number"
                step="any"
                value={minText}
                placeholder="例如：0"
                onChange={(event) => setMinText(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-max`}>最大值 max（可选）</Label>
              <Input
                id={`${idPrefix}-max`}
                type="number"
                step="any"
                value={maxText}
                placeholder="例如：100"
                onChange={(event) => setMaxText(event.target.value)}
              />
            </div>
          </div>
        ) : null}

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
            {isPending ? '保存中…' : mode === 'create' ? '创建 Tag' : '保存'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface DeleteTagDialogProps {
  tag: TagSummary;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function DeleteTagDialog({
  tag,
  isPending,
  error,
  onClose,
  onConfirm,
}: DeleteTagDialogProps) {
  return (
    <Modal titleId="delete-tag-title" onClose={onClose} className="max-w-[420px]">
      <h2 id="delete-tag-title" className="text-base font-semibold text-ink">
        删除 Tag「{tag.name}」？
      </h2>
      <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
        删除后，该网关上报的 <code className="font-mono text-ink">{tag.key}</code>{' '}
        数据将不再被白名单接受。此操作不可撤销。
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
