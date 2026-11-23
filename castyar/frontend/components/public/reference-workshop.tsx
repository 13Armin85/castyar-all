"use client";
import { useState, type ReactNode } from "react";
import { Dialog } from "../dialog";
import { Icon } from "../icon";
import { RegisterWorkshop } from "./site-actions";
import { siteDate, siteNumber, type SiteContent } from "@/lib/public-site";
export function ReferenceWorkshop({
  event: e,
  children,
}: {
  event: SiteContent;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <a
        href={"/academy/" + encodeURIComponent(e.id)}
        onClick={(ev) => {
          ev.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </a>
      <Dialog
        id={"workshop-" + e.id}
        open={open}
        onClose={() => setOpen(false)}
        labelledBy={"workshop-title-" + e.id}
        closeAttribute="data-close-workshop"
        className="modal wide"
      >
        <div className="ev-cover" style={{ aspectRatio: "16/8" }}>
          <img src={e.image} alt="" />
          <span className="chip">{e.data.type}</span>
        </div>
        <div className="modal-body">
          <h2
            id={"workshop-title-" + e.id}
            style={{ fontSize: "var(--t-xl)", fontWeight: 900 }}
          >
            {e.title}
          </h2>
          <div className="kv2">
            {[
              ["user-round", "مدرس / برگزارکننده", e.data.host],
              ["calendar-days", "تاریخ", siteDate(e.startsAt)],
              ["map-pin", "محل", e.data.city],
            ].map(([icon, k, v]) => (
              <div key={k}>
                <small>
                  <Icon name={icon || "info"} />
                  {k}
                </small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <p
            className="muted"
            style={{ fontSize: "var(--t-sm)", lineHeight: 2 }}
          >
            {e.summary}
          </p>
          {e.data.blocks?.map((b, i) => (
            <section key={i}>
              {b.heading && <h3>{b.heading}</h3>}
              <p className="txt">{b.text}</p>
            </section>
          ))}
          <div className="ck-sum">
            <div>
              <span>هزینه ثبت‌نام</span>
              <b>{e.price ? siteNumber(e.price) + " تومان" : "رایگان"}</b>
            </div>
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={() => setOpen(false)}>
            بستن
          </button>
          <RegisterWorkshop event={e} paymentAvailable={false} />
        </div>
      </Dialog>
    </>
  );
}
