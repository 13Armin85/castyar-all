"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "../dialog";
import { Icon } from "../icon";
import { useApp } from "../app-provider";
import { siteNumber, type SiteConfig } from "@/lib/public-site";

export type ProfileGate = { need: "login" | "gold"; context: string };
export function ReferenceGate({
  gate,
  config,
  onClose,
}: {
  gate: ProfileGate | null;
  config: SiteConfig | null;
  onClose: () => void;
}) {
  const app = useApp();
  const path = usePathname(),
    router = useRouter(),
    need = gate?.need || "login",
    content = config?.profileGates?.[need];
  const login = "/login?next=" + encodeURIComponent(path);
  const plan = config?.plans.find((p) => p.key === "gold");
  if (
    !gate ||
    !content ||
    (need === "login" && app.me && app.phase !== "anonymous")
  )
    return null;
  return (
    <Dialog
      id="profile-access"
      open={!!gate}
      onClose={onClose}
      labelledBy="profile-access-title"
      closeAttribute="data-close-profile-access"
    >
      <button className="icon-btn modal-x" aria-label="بستن" onClick={onClose}>
        <Icon name="x" />
      </button>
      <div className="up-body">
        <div className={"up-ico " + (need === "gold" ? "gold" : "")}>
          <Icon name={content.icon} />
        </div>
        <h3 id="profile-access-title">{content.title}</h3>
        {gate?.context && (
          <p>
            <b>{gate.context}</b>
          </p>
        )}
        <p>{content.text}</p>
        <ul className="up-feats">
          {content.features.map((f) => (
            <li key={f}>
              <Icon name="check" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
        {need === "gold" && plan && (
          <div className="up-price">
            {!!plan.old && <s>{siteNumber(plan.old)}</s>}
            <b>{siteNumber(plan.price)}</b>
            <small>تومان / سالانه</small>
            {!!plan.discountPercent && (
              <span className="plan-off">
                {siteNumber(plan.discountPercent || 0)}٪ تخفیف
              </span>
            )}
          </div>
        )}
      </div>
      <div className="modal-foot">
        <Link
          prefetch={false}
          href={need === "login" ? login : "/membership"}
          className="btn"
          onClick={onClose}
        >
          <Icon name={content.secondary.icon} />
          {content.secondary.label}
        </Link>
        {need === "login" ? (
          <Link
            prefetch={false}
            href={login}
            className="btn btn-accent"
            onClick={onClose}
          >
            <Icon name={content.primary.icon} />
            {content.primary.label}
          </Link>
        ) : (
          <button
            className="btn btn-accent"
            disabled={!config?.paymentAvailable}
            onClick={() => {
              onClose();
              router.push("/membership");
            }}
          >
            <Icon name={content.primary.icon} />
            {content.primary.label}
          </button>
        )}
      </div>
    </Dialog>
  );
}
