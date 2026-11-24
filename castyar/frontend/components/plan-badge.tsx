import { Icon } from "./icon";

const badges = {
  gold: { icon: "crown", label: "پلن طلایی" },
  silver: { icon: "medal", label: "پلن نقره‌ای" },
  free: { icon: "sparkles", label: "پلن رایگان" },
  expired: { icon: "clock-alert", label: "اشتراک منقضی شده" },
} as const;

export function PlanBadge({ plan, id }: { plan: string; id?: string }) {
  const kind = Object.hasOwn(badges, plan) ? (plan as keyof typeof badges) : "free";
  const badge = badges[kind];
  return (
    <span
      id={id}
      className={`membership-emblem membership-emblem--${kind}`}
      role="img"
      aria-label={badge.label}
      title={badge.label}
    >
      <Icon name={badge.icon} />
    </span>
  );
}
