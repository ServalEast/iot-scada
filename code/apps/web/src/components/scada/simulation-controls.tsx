import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PLANT_SCENARIOS, type PlantScenarioId } from '@/lib/visualization';

export interface SimulationControlsProps {
  scenario: PlantScenarioId;
  onScenarioChange: (scenario: PlantScenarioId) => void;
  jitter?: boolean;
  onToggleJitter?: () => void;
}

/**
 * Shared simulation toolbar controls (preset plant scenario selector with alarm
 * highlight + optional 2-second live jitter switch) reused across the SCADA
 * editor, runtime preview, and Dashboard header.
 */
export function SimulationControls({
  scenario,
  onScenarioChange,
  jitter,
  onToggleJitter,
}: SimulationControlsProps) {
  const isAlarmScenario = scenario === 'effluent_alarm' || scenario === 'pump_fault';

  return (
    <>
      <div className="relative inline-flex items-center">
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute left-2.5 top-1/2 size-2 -translate-y-1/2 rounded-full',
            isAlarmScenario ? 'bg-danger' : 'bg-success',
          )}
        />
        <select
          aria-label="工况情景"
          value={scenario}
          onChange={(event) => onScenarioChange(event.target.value as PlantScenarioId)}
          className={cn(
            'h-8 appearance-none rounded-md border bg-surface py-0 pl-6 pr-7 text-xs font-medium leading-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isAlarmScenario
              ? 'border-danger/60 bg-danger-soft text-danger-soft-foreground'
              : 'border-line text-ink',
          )}
        >
          {PLANT_SCENARIOS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
        />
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
              'relative h-4 w-7 rounded-full transition-colors',
              jitter ? 'bg-success' : 'bg-subtle',
            )}
          >
            <span
              className={cn(
                'absolute top-0.5 size-3 rounded-full bg-white transition-transform',
                jitter ? 'translate-x-3.5' : 'translate-x-0.5',
              )}
            />
          </span>
          2s 微波动
        </button>
      ) : null}
    </>
  );
}
