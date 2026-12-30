import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { PLANT_SCENARIOS, type PlantScenarioId } from '@/lib/visualization';

export interface SimulationControlsProps {
  scenario: PlantScenarioId;
  onScenarioChange: (scenario: PlantScenarioId) => void;
  jitter?: boolean;
  onToggleJitter?: () => void;
}

const ALARM_SCENARIOS = new Set<PlantScenarioId>(['effluent_alarm', 'pump_fault']);

/**
 * Shared simulation toolbar controls (custom themed scenario dropdown with alarm
 * highlight + optional 2-second live jitter switch) reused across the SCADA
 * editor, runtime preview, and Dashboard header.
 */
export function SimulationControls({
  scenario,
  onScenarioChange,
  jitter,
  onToggleJitter,
}: SimulationControlsProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const isAlarmScenario = ALARM_SCENARIOS.has(scenario);
  const activeOption =
    PLANT_SCENARIOS.find((option) => option.id === scenario) ?? PLANT_SCENARIOS[0]!;

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          aria-label="工况情景"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'inline-flex h-8 items-center gap-2 rounded-md border bg-surface px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isAlarmScenario
              ? 'border-danger/60 bg-danger-soft text-danger-soft-foreground hover:bg-danger-soft/80'
              : 'border-line text-ink hover:bg-subtle',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'size-2 shrink-0 rounded-full',
              isAlarmScenario ? 'bg-danger' : 'bg-success',
            )}
          />
          <span className="whitespace-nowrap">{activeOption.label}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-3.5 shrink-0 text-ink-muted transition-transform',
              open && 'rotate-180',
            )}
          />
        </button>

        {open ? (
          <div
            role="listbox"
            aria-label="选择工况情景"
            className="absolute right-0 top-full z-40 mt-1.5 w-44 rounded-lg border border-line bg-surface p-1 shadow-lg"
          >
            {PLANT_SCENARIOS.map((option) => {
              const selected = option.id === scenario;
              const alarm = ALARM_SCENARIOS.has(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onScenarioChange(option.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex h-8 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? alarm
                        ? 'bg-danger-soft text-danger-soft-foreground'
                        : 'bg-brand-soft text-brand-soft-foreground'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'size-2 shrink-0 rounded-full',
                        alarm ? 'bg-danger' : 'bg-success',
                      )}
                    />
                    <span className="truncate">{option.label}</span>
                  </span>
                  {selected ? <Check aria-hidden="true" className="size-3.5 shrink-0" /> : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {onToggleJitter !== undefined && jitter !== undefined ? (
        <button
          type="button"
          role="switch"
          aria-checked={jitter}
          aria-label="2s 微波动"
          onClick={onToggleJitter}
          className="inline-flex h-8 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden="true"
            className={cn(
              'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
              jitter ? 'bg-success' : 'bg-subtle',
            )}
          >
            <span
              className={cn(
                'pointer-events-none absolute left-0.5 top-0.5 size-3 rounded-full bg-white shadow-xs transition-transform',
                jitter ? 'translate-x-3' : 'translate-x-0',
              )}
            />
          </span>
          <span className="whitespace-nowrap">2s 微波动</span>
        </button>
      ) : null}
    </>
  );
}
