import { useGT } from "gt-react";
import { InfoIcon, RotateCwIcon } from "lucide-react";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function DiffFileStatus({ error, retry }: { error: boolean; retry: () => void }) {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={error ? gt`Retry loading diff` : gt`Partial diff preview`}
          onClick={(event) => {
            event.stopPropagation();
            if (error) retry();
          }}
        />
      }
      label={
        error
          ? gt`Retry loading diff`
          : gt`This file is too large to show in full. Counts include all changes.`
      }
    >
      {error ? (
        <RotateCwIcon className="size-3 text-destructive transition-transform duration-180 ease-(--spring-snappy) group-hover:rotate-45 motion-reduce:transition-none" />
      ) : (
        <InfoIcon className="size-3 text-warning/85" />
      )}
    </SharedTooltipTrigger>
  );
}
