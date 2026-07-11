import { AlertTriangle, PauseCircle, PlayCircle, ShieldAlert } from "lucide-react";
import type { CockpitNextAction, CockpitRecoveryInfo } from "@ai-novel/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface NextActionPanelProps {
  nextAction: CockpitNextAction;
  recovery: CockpitRecoveryInfo;
  onPrimaryAction?: () => void;
  primaryDisabled?: boolean;
  primaryBusy?: boolean;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  secondaryDisabled?: boolean;
}

export default function NextActionPanel({
  nextAction,
  recovery,
  onPrimaryAction,
  primaryDisabled = false,
  primaryBusy = false,
  secondaryLabel,
  onSecondaryAction,
  secondaryDisabled = false,
}: NextActionPanelProps) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card className="rounded-lg">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">下一步</CardTitle>
            {nextAction.requiresUserDecision ? (
              <Badge variant="secondary">需要你确认</Badge>
            ) : (
              <Badge variant="outline">系统可继续</Badge>
            )}
          </div>
          <CardDescription>{nextAction.title}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{nextAction.description}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={onPrimaryAction}
              disabled={primaryDisabled || primaryBusy}
            >
              <PlayCircle className="mr-2 h-4 w-4" />
              {primaryBusy ? "处理中…" : nextAction.primaryCta}
            </Button>
            {secondaryLabel && onSecondaryAction ? (
              <Button
                type="button"
                variant="outline"
                onClick={onSecondaryAction}
                disabled={secondaryDisabled || primaryBusy}
              >
                {secondaryLabel}
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-lg">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">暂停 / 恢复</CardTitle>
            {recovery.isPaused ? <Badge variant="secondary">已暂停</Badge> : null}
            {recovery.isFailed ? <Badge variant="destructive">待恢复</Badge> : null}
            {recovery.isWaitingConfirmation ? <Badge variant="outline">待确认</Badge> : null}
            {!recovery.isPaused && !recovery.isFailed && !recovery.isWaitingConfirmation ? (
              <Badge variant="outline">正常</Badge>
            ) : null}
          </div>
          <CardDescription>失败或暂停不会丢掉已确认的内容</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p className="flex items-start gap-2 text-foreground">
            {recovery.isFailed ? (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            ) : recovery.isPaused ? (
              <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            <span>{recovery.userMessage}</span>
          </p>
          {recovery.resumeTargetStepKey ? (
            <p className="text-xs">
              恢复目标步骤：<code className="rounded bg-muted px-1">{recovery.resumeTargetStepKey}</code>
            </p>
          ) : null}
          {recovery.reason ? (
            <p className="text-xs text-muted-foreground">原因：{recovery.reason}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
