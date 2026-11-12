"use client";
import Link from "next/link";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
export function ExpiredBanner({
  extra = "",
  renew = true,
}: {
  extra?: string;
  renew?: boolean;
}) {
  const { me } = useApp();
  if (me?.plan !== "expired") return null;
  return (
    <div className="expired-banner" role="alert">
      <Icon name="triangle-alert" />
      <div>
        <b>
          اعتبار پلن {me.previousPlan === "silver" ? "نقره‌ای" : "طلایی"} شما به
          پایان رسیده و وضعیت پروفایل شما در حالت رایگان قرار گرفته است.
        </b>
        {extra && <p>{extra}</p>}
      </div>
      {renew && (
        <Link href="/plans" className="btn btn-sm expired-renew">
          <Icon name="refresh-cw" />
          تمدید پلن
        </Link>
      )}
    </div>
  );
}
