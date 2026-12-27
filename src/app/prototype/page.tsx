import Link from "next/link";
import { requireAuth } from "@/app/landing/data";
import { concepts, prototypePath, type Variant } from "./design";
export default async function PrototypeIndex() {
  await requireAuth();
  return <main className="wd-lab" data-variant="a"><div className="wd-index">
    <Link prefetch={false} href="/landing" className="wd-link">← Kembali ke aplikasi</Link>
    <p className="wd-kicker">Warga Digital / Design Lab</p>
    <h1>Lingkungan yang sama.<br/>Tiga cara melihatnya.</h1>
    <p>Bandingkan rancangan menggunakan sesi, konfigurasi, dan data asli aplikasi. Prototype hanya untuk melihat data; tindakan transaksi dan pengelolaan tetap melalui halaman asli.</p>
    <div className="wd-choices">{(Object.keys(concepts) as Variant[]).map((variant) =>
      <Link prefetch={false} key={variant} href={prototypePath(variant)} data-choice={variant} className="wd-choice">
        <span className="wd-choice-letter">{variant.toUpperCase()}</span>
        <h2>{concepts[variant].name}</h2><p>{concepts[variant].description}</p><span className="wd-link">Buka prototype →</span>
      </Link>
    )}</div>
  </div></main>;
}
