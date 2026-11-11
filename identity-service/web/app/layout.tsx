import type { Metadata } from "next";
import "./style.css";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Identity API | سرویس مستقل کاربران",description:"مستندات و آزمایش API کاربران و آواتار؛ gRPC و JSON"};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="fa" dir="rtl"><body>{children}</body></html>}
