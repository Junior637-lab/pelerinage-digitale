import { useMemo, useState } from "react";
import {
  PILGRIMAGES,
  resolvePilgrimageKey,
  type CampaignStatus,
  type PilgrimageCampaign,
  type PilgrimRecord,
} from "../domain";

export function recordMatchesCampaign(record: PilgrimRecord, campaign: PilgrimageCampaign): boolean {
  if (record.campaignId != null) return record.campaignId === campaign.id;
  return record.pel === campaign.pel && record.ed === campaign.edition_year;
}

export function campaignStatusLabel(status: CampaignStatus): string {
  if (status === "ouvert") return "Ouverte";
  if (status === "ferme") return "Fermée";
  if (status === "termine") return "Archivée / Terminée";
  return "Brouillon";
}

export function useCampaignScope(
  records: PilgrimRecord[],
  campaigns: PilgrimageCampaign[],
  activeCampaign: PilgrimageCampaign | null,
) {
  const [selectedCampaignKey, setSelectedCampaignKey] = useState<string>("auto");

  const openCampaigns = useMemo(
    () => campaigns.filter((c) => c.status === "ouvert"),
    [campaigns],
  );
  const archivedCampaigns = useMemo(
    () => campaigns.filter((c) => c.status !== "ouvert"),
    [campaigns],
  );

  // Par défaut : uniquement la campagne ouverte.
  // Si aucune campagne n'est ouverte : vue à 0 (archives accessibles via le sélecteur).
  const activeCampaignView = useMemo(() => {
    if (selectedCampaignKey === "all" || selectedCampaignKey === "none") return null;
    if (selectedCampaignKey === "auto") return activeCampaign || openCampaigns[0] || null;
    const id = Number(selectedCampaignKey);
    return campaigns.find((c) => c.id === id) || activeCampaign || openCampaigns[0] || null;
  }, [selectedCampaignKey, activeCampaign, openCampaigns, campaigns]);

  const effectiveSelectValue =
    selectedCampaignKey === "auto"
      ? (activeCampaignView ? String(activeCampaignView.id) : "none")
      : selectedCampaignKey;

  const isAllMode = selectedCampaignKey === "all";
  const isNoOpenMode = effectiveSelectValue === "none";

  const scopedRecords = useMemo(() => {
    if (isAllMode) return records;
    if (!activeCampaignView) return [];
    return records.filter((r) => recordMatchesCampaign(r, activeCampaignView));
  }, [records, activeCampaignView, isAllMode]);

  return {
    selectedCampaignKey,
    setSelectedCampaignKey,
    effectiveSelectValue,
    activeCampaignView,
    openCampaigns,
    archivedCampaigns,
    isAllMode,
    isNoOpenMode,
    scopedRecords,
  };
}

export function CampaignFilterBar({
  label = "Campagne affichée",
  value,
  onChange,
  onResetToOpen,
  selectedCampaignKey,
  openCampaigns,
  archivedCampaigns,
  activeCampaignView,
  totalRecordsCount,
  isNoOpenMode,
  actions,
}: {
  label?: string;
  value: string;
  onChange: (nextValue: string) => void;
  onResetToOpen: () => void;
  selectedCampaignKey: string;
  openCampaigns: PilgrimageCampaign[];
  archivedCampaigns: PilgrimageCampaign[];
  activeCampaignView: PilgrimageCampaign | null;
  totalRecordsCount: number;
  isNoOpenMode: boolean;
  actions?: React.ReactNode;
}) {
  const activePelKey = activeCampaignView
    ? resolvePilgrimageKey(activeCampaignView.pel, activeCampaignView.title)
    : null;
  const activePelConfig = activePelKey ? PILGRIMAGES[activePelKey] : null;

  return (
    <>
      <section
        className="react-card"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.9rem",
          alignItems: "flex-end",
          justifyContent: "space-between",
        }}
      >
        <label style={{ flex: "1 1 260px", maxWidth: 460, margin: 0 }}>
          <span>{label}</span>
          <select value={value} onChange={(e) => onChange(e.target.value)}>
            {openCampaigns.length === 0 && (
              <option value="none">Aucune campagne ouverte (vue à 0)</option>
            )}
            {openCampaigns.length > 0 && (
              <optgroup label="Campagne(s) ouverte(s) en cours">
                {openCampaigns.map((c) => {
                  const pel = resolvePilgrimageKey(c.pel, c.title);
                  return (
                    <option key={c.id} value={String(c.id)}>
                      {c.title} — {PILGRIMAGES[pel].shortName} {c.edition_year} (Ouverte)
                    </option>
                  );
                })}
              </optgroup>
            )}
            {archivedCampaigns.length > 0 && (
              <optgroup label="Archives / campagnes passées (conservées)">
                {archivedCampaigns.map((c) => {
                  const pel = resolvePilgrimageKey(c.pel, c.title);
                  return (
                    <option key={c.id} value={String(c.id)}>
                      {c.title} — {PILGRIMAGES[pel].shortName} {c.edition_year} ({campaignStatusLabel(c.status)})
                    </option>
                  );
                })}
              </optgroup>
            )}
            <optgroup label="Vue globale">
              <option value="all">Toutes les campagnes cumulées ({totalRecordsCount} dossiers)</option>
            </optgroup>
          </select>
        </label>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          {activeCampaignView && (
            <span className="react-badge">
              {campaignStatusLabel(activeCampaignView.status)} · {activePelConfig?.shortName} {activeCampaignView.edition_year}
            </span>
          )}
          {selectedCampaignKey !== "auto" && openCampaigns.length > 0 && (
            <button type="button" className="btn sm sec" onClick={onResetToOpen}>
              Revenir à la campagne ouverte
            </button>
          )}
          {actions}
        </div>
      </section>

      {isNoOpenMode && (
        <div className="react-notice info">
          Aucune campagne n’est actuellement ouverte : la vue est à <b>0</b> pour ne pas mélanger les anciens pèlerinages. Choisissez une campagne passée dans le sélecteur ci-dessus pour consulter ses archives.
        </div>
      )}
    </>
  );
}
