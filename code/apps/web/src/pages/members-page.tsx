import { Button } from '@/components/ui/button';

export function MembersPage() {
  return (
    <section className="rounded-lg border border-line bg-surface p-6">
      <h1 className="text-2xl font-bold leading-tight text-ink">成员与邀请</h1>
      <p className="mt-2 text-sm text-ink-secondary">
        应用外壳已就绪。成员列表、角色控制、邀请链接与空间设置将在后续版本中接入。
      </p>
      <div className="mt-6">
        <Button disabled title="即将在后续版本提供">
          + 生成邀请链接
        </Button>
      </div>
    </section>
  );
}
