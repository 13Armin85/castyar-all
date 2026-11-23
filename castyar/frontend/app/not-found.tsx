import Link from "next/link";
export default function NotFound() {
  return (
    <div className="s-wrap">
      <section className="card site-text">
        <h1>این صفحه در دسترس نیست</h1>
        <p>
          ممکن است نشانی تغییر کرده باشد یا صاحب محتوا انتشار عمومی را متوقف
          کرده باشد.
        </p>
        <Link className="btn btn-accent" href="/">
          بازگشت به صفحه نخست
        </Link>
      </section>
    </div>
  );
}
