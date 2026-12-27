import { Compass, Lock } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Feedback";
import { t } from "@/lib/i18n";
import { useSeo } from "@/lib/seo";

export default function NotFound({ title = t("We could not find that page") }: { title?: string }) {
  useSeo({ title: t("Page not found"), noindex: true });
  return (
    <EmptyState
      level="h1"
      icon={Compass}
      title={title}
      action={
        <>
          <ButtonLink to="/search">{t("See all products")}</ButtonLink>
          <ButtonLink variant="secondary" to="/help">
            {t("Get help")}
          </ButtonLink>
        </>
      }
    >
      {t("The address may be mistyped, or the page may have moved. Search above, or start from one of these.")}
    </EmptyState>
  );
}
export function Forbidden() {
  useSeo({ title: t("No access"), noindex: true });
  return (
    <EmptyState
      level="h1"
      icon={Lock}
      title={t("You do not have access to this page")}
      action={<ButtonLink to="/">{t("Go to the store")}</ButtonLink>}
    >
      {t("Your account does not have permission to open it. If you need access, ask a store administrator.")}
    </EmptyState>
  );
}
