import { parseNewThreadLink } from "@t3tools/client-runtime/prompt-links";
import { createFileRoute } from "@tanstack/react-router";
import { T, useMessages } from "gt-react";
import { Link2OffIcon } from "lucide-react";
import { NewThreadLinkView } from "../components/promptLinks/NewThreadLinkView";
import { useRawLocationSearch } from "../components/promptLinks/useRawLocationSearch";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { SpecularHeroCard } from "../components/ui/standalone-page";
import { useFormattingLocale } from "../i18n/I18nProvider";

function NewThreadLinkRoute() {
  const search = useRawLocationSearch();
  const resolve = useMessages();
  const locale = useFormattingLocale();
  const parsed = parseNewThreadLink(search, resolve, { locale });
  if (!parsed.ok) {
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
        <Empty className="flex-1">
          <SpecularHeroCard maxWidth="md">
            <EmptyHeader className="max-w-none">
              <EmptyMedia className="mb-4" variant="icon">
                <Link2OffIcon className="text-warning-foreground" />
              </EmptyMedia>
              <EmptyTitle>
                <T>Could not open the link</T>
              </EmptyTitle>
              <EmptyDescription>{parsed.error}</EmptyDescription>
            </EmptyHeader>
          </SpecularHeroCard>
        </Empty>
      </SidebarInset>
    );
  }
  return <NewThreadLinkView key={search} link={parsed.value} />;
}

export const Route = createFileRoute("/_chat/new")({
  component: NewThreadLinkRoute,
});
