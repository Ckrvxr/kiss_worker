import { Icon } from "../../components/Icon";
import { useI18n } from "../../../i18n/i18n";

export function CapabilityEmptyState() {
  const { t } = useI18n();

  return (
    <section
      aria-labelledby="capabilities-combos-title"
      class="capabilities-empty-state"
    >
      <div class="capabilities-empty-state__visual" aria-hidden="true">
        <div class="capabilities-empty-state__halo capabilities-empty-state__halo--outer" />
        <div class="capabilities-empty-state__halo capabilities-empty-state__halo--inner" />
        <div class="capabilities-empty-state__mark">
          <Icon name="sparkle-highlight" size={34} />
        </div>
        <span class="capabilities-empty-state__orbit-dot" />
        <span class="capabilities-empty-state__orbit-dot capabilities-empty-state__orbit-dot--small" />
      </div>
      <p class="capabilities-empty-state__eyebrow">
        {t("capabilities.combos.eyebrow")}
      </p>
      <h2 id="capabilities-combos-title">{t("capabilities.combos.title")}</h2>
      <p class="capabilities-empty-state__description">
        {t("capabilities.combos.description")}
      </p>
      <div class="capabilities-empty-state__status" role="status">
        <span class="capabilities-empty-state__status-dot" aria-hidden="true" />
        <span>{t("capabilities.combos.comingSoon")}</span>
      </div>
      <p class="capabilities-empty-state__note">
        {t("capabilities.combos.note")}
      </p>
    </section>
  );
}
