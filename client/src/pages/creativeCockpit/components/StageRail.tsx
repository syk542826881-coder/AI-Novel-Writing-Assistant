import { CheckCircle2, Circle, Lock, AlertTriangle } from "lucide-react";
import type { CockpitStageProgress, CreativeCockpitStageId } from "@ai-novel/shared";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface StageRailProps {
  stages: CockpitStageProgress[];
  activeStageId: CreativeCockpitStageId;
  onSelect: (stageId: CreativeCockpitStageId) => void;
}

function StageIcon({ status }: { status: CockpitStageProgress["status"] }) {
  if (status === "done") {
    return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
  }
  if (status === "current") {
    return <Circle className="h-4 w-4 text-primary" />;
  }
  if (status === "needs_attention") {
    return <AlertTriangle className="h-4 w-4 text-amber-600" />;
  }
  return <Lock className="h-4 w-4 text-muted-foreground/60" />;
}

export default function StageRail({ stages, activeStageId, onSelect }: StageRailProps) {
  return (
    <ol className="space-y-2" aria-label="创作八阶段">
      {stages.map((stage) => {
        const isActive = stage.stageId === activeStageId;
        const canBrowse = stage.status !== "locked";
        return (
          <li key={stage.stageId}>
            <Button
              type="button"
              variant={isActive ? "default" : "ghost"}
              disabled={!canBrowse}
              onClick={() => onSelect(stage.stageId)}
              className={cn(
                "h-auto w-full justify-start gap-3 px-3 py-2 text-left",
                !canBrowse && "opacity-50",
              )}
              title={canBrowse ? stage.beginnerHint : "完成前面的阶段后即可查看"}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-background/60 text-xs font-semibold">
                {stage.order}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  <StageIcon status={stage.status} />
                  <span className="truncate">{stage.label}</span>
                </span>
                {isActive ? (
                  <span className="mt-0.5 block text-[11px] font-normal opacity-90">
                    {stage.beginnerHint}
                  </span>
                ) : null}
              </span>
            </Button>
          </li>
        );
      })}
    </ol>
  );
}
