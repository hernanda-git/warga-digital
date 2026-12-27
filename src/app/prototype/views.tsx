import Link from "next/link";
import { ArrowLeftIcon, ArrowRightIcon, BanknotesIcon, BellIcon, BuildingOffice2Icon, HomeIcon, ShoppingBagIcon, UserCircleIcon, WrenchScrewdriverIcon } from "@heroicons/react/24/outline";
import { formatRupiah } from "@/lib/kas-rt-utils";
import { IPL_MONTHLY_AMOUNT, IPL_MONTHS_PER_YEAR } from "@/lib/kas-rt-ipl";
import type { HeaderProfile } from "@/types/landing";
import type { ResidentPostItem } from "@/components/landing/ResidentPostsSection";
import type { JualanGoodsWithMedia } from "@/types/jualan";
import type { JasaServiceWithMedia } from "@/types/database";
import type { KasRtTotals, TransactionItem, KasRtCategory } from "@/types/kas-rt";
import { concepts, prototypePath, type Variant, type Screen } from "./design";
import type { PrototypeIpl } from "./data";

const months = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const currency = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "Tidak tersedia" : formatRupiah(n);
function dateLabel(date: string | undefined) {
  if (!date) return "Tanggal tidak tersedia";
  const value = new Date(date.length === 10 ? date + "T00:00:00Z" : date);
  return Number.isNaN(value.getTime()) ? date : value.toLocaleDateString("id-ID", { timeZone: date.length === 10 ? "UTC" : "Asia/Jakarta", day: "numeric", month: "short", year: "numeric" });
}

export function PrototypeShell({ variant, screen, community, query = "", children }: { variant: Variant; screen: Screen; community: string; query?: string; children: React.ReactNode }) {
  const nav = [
    { title: "Beranda", href: prototypePath(variant), icon: HomeIcon, active: screen === "" },
    { title: "IPL", href: prototypePath(variant, "ipl"), icon: BuildingOffice2Icon, active: screen === "ipl" },
    { title: "Kas RT", href: prototypePath(variant, "kas-rt"), icon: BanknotesIcon, active: screen === "kas-rt" },
    { title: "Pasar", href: prototypePath(variant, "market"), icon: ShoppingBagIcon, active: screen === "market" },
    { title: "Profil", href: "/profil", icon: UserCircleIcon, active: false },
  ];
  return <div className="wd-lab" data-variant={variant}>
    <a className="wd-skip" href="#wd-content">Lewati ke konten</a>
    <div className="wd-previewbar">
      <Link prefetch={false} href="/prototype">Design Lab</Link><span className="wd-live">Data asli • Tampilan preview</span>
      <nav aria-label="Pilih desain" className="wd-variants">{(Object.keys(concepts) as Variant[]).map(v =>
        <Link prefetch={false} key={v} href={prototypePath(v, screen) + query} aria-current={v === variant ? "page" : undefined} aria-label={concepts[v].name}>{v.toUpperCase()}</Link>
      )}</nav><Link prefetch={false} href="/landing">Keluar</Link>
    </div>
    <div className="wd-shell">
      <header className="wd-header"><Link prefetch={false} href={prototypePath(variant)} className="wd-brand"><span className="wd-mark"><HomeIcon/></span><span><strong>Warga Digital</strong><small>{community}</small></span></Link>
        <div className="wd-header-icons"><Link prefetch={false} href="/notifikasi" aria-label="Notifikasi"><BellIcon/></Link><Link prefetch={false} href="/profil" aria-label="Profil"><UserCircleIcon/></Link></div>
      </header>
      <nav className="wd-nav" aria-label="Navigasi utama">{nav.map(n => <Link prefetch={false} key={n.title} href={n.href} aria-current={n.active ? "page" : undefined}><n.icon/><span>{n.title}</span></Link>)}</nav>
      <main id="wd-content" className="wd-content" data-screen={screen || "home"}>{children}</main>
    </div>
  </div>;
}
function Heading({ title, description, variant }: { title: string; description: string; variant: Variant }) {
  return <div className="wd-pagehead"><Link prefetch={false} className="wd-back" href={prototypePath(variant)} aria-label="Kembali ke beranda"><ArrowLeftIcon/></Link><div><h1>{title}</h1><p>{description}</p></div></div>;
}
function Section({ title, link, children }: { title: string; link?: string; children: React.ReactNode }) {
  return <section className="wd-section"><div className="wd-sectionhead"><h2>{title}</h2>{link && <Link prefetch={false} className="wd-link" href={link}>Lihat semua <ArrowRightIcon/></Link>}</div>{children}</section>;
}
function IplQuick({ data, variant }: { data: PrototypeIpl; variant: Variant }) {
  const covered = data.months?.filter(m => m.status === "full" || m.status === "credited").length;
  const remaining = data.months?.find(m => m.status === "partial" || m.status === "unpaid");
  return <Link prefetch={false} className="wd-quick" href={prototypePath(variant, "ipl")}><BuildingOffice2Icon className="wd-quickicon"/><div>
    <p className="wd-kicker">IPL {data.year}</p><strong>{data.failed ? "Status tidak tersedia" : !data.house ? "Rumah belum terhubung" : remaining ? currency(IPL_MONTHLY_AMOUNT - remaining.paidAmount) : data.months === null ? "Status tidak tersedia" : "Semua bulan tercakup"}</strong>
    <small>{remaining ? "Sisa iuran " + months[remaining.month - 1] : "Lihat status bulanan"}{covered !== undefined ? " • " + covered + "/" + IPL_MONTHS_PER_YEAR + " bulan tercakup" : ""}</small></div><ArrowRightIcon className="wd-arrow"/></Link>;
}
export function HomeView({ variant, profile, community, ipl, hero, articles, articleError, goods, services, canSubmit }: {
  variant: Variant; profile: HeaderProfile; community: string; ipl: PrototypeIpl; hero: KasRtTotals | null; articles: ResidentPostItem[]; articleError: string | null; goods: JualanGoodsWithMedia[]; services: JasaServiceWithMedia[]; canSubmit: boolean;
}) {
  const name = profile.name?.split(" ")[0] || "Warga";
  const modules = [
    ["Kas RT", "Saldo dan transaksi", prototypePath(variant,"kas-rt")],
    ["IPL", "Iuran lingkungan", prototypePath(variant,"ipl")],
    ["Jual Beli", "Produk tetangga", prototypePath(variant,"market")],
    ["Jasa", "Keahlian warga", prototypePath(variant,"market")+"#jasa"],
    ["Asset RT", "Aset lingkungan", "/asset-rt"],
    ["Organisasi", "Struktur pengurus", "/organisasi"],
    ["Artikel", "Berita dan pengumuman", "/artikel"],
    ["Notifikasi", "Kabar terbaru", "/notifikasi"],
  ];
  return <>
    <section className="wd-hero">
      <div className="wd-herocopy"><p className="wd-kicker">{community}</p><h1>{variant === "a" ? "Halo, " + name + "." : variant === "b" ? "Selamat datang, " + name + "." : "Hai, " + name + "!"}</h1><p>{variant === "a" ? "Tetangga dekat, urusan sehari-hari lebih mudah." : variant === "b" ? "Informasi lingkungan dan layanan dalam satu tempat." : "Lingkunganmu, dalam genggaman."}</p></div>
      {variant === "a" && <img className="wd-neighborhood" src="/prototype/neighborhood.svg" alt="" />}
      {variant === "c" && <svg className="wd-orbit" viewBox="0 0 180 180" aria-hidden="true"><circle cx="90" cy="90" r="70"/><circle cx="90" cy="90" r="45"/><ellipse cx="90" cy="90" rx="83" ry="32" transform="rotate(-35 90 90)"/><circle cx="38" cy="44" r="7" fill="#e9edac"/><circle cx="131" cy="111" r="9" fill="#e9edac"/></svg>}
    </section>
    <div className="wd-quickgrid"><IplQuick data={ipl} variant={variant}/><Link prefetch={false} href={prototypePath(variant,"kas-rt")} className="wd-quick"><BanknotesIcon className="wd-quickicon"/><div><p className="wd-kicker">Saldo Kas RT</p><strong>{currency(hero?.balance)}</strong><small>Ringkasan dan transaksi</small></div><ArrowRightIcon className="wd-arrow"/></Link></div>
    <div className="wd-utility"><Link prefetch={false} href="/organisasi">Kontak pengurus <ArrowRightIcon/></Link>{canSubmit && <Link prefetch={false} href="/kas-rt/new">Catat IPL di aplikasi asli <ArrowRightIcon/></Link>}</div>
    <div className="wd-columns">
      <Section title="Info warga" link="/artikel">{articleError ? <p className="wd-empty">{articleError}</p> : articles.length ? articles.map(article => <Link prefetch={false} className="wd-news" href={"/artikel/"+encodeURIComponent(article.id)} key={article.id}><time>{dateLabel(article.createdAt)}</time><div><strong>{article.title}</strong>{article.excerpt && <small>{article.excerpt}</small>}</div><ArrowRightIcon/></Link>) : <p className="wd-empty">Belum ada artikel yang ditampilkan.</p>}</Section>
      <Section title="Layanan warga"><div className="wd-modules">{modules.map(([label,desc,href])=><Link prefetch={false} key={label} href={href}><div><strong>{label}</strong><small>{desc}</small></div><ArrowRightIcon/></Link>)}</div></Section>
    </div>
    <Section title="Dari tetangga" link={prototypePath(variant,"market")}><ProductList goods={goods.slice(0,4)} services={services.slice(0,2)} compact/></Section>
  </>;
}
function Ledger({ transactions }: { transactions: TransactionItem[] }) {
  return <div className="wd-ledger">{transactions.map(tx => <article key={tx.id} className="wd-transaction" data-type={tx.type}><div><strong>{tx.title}</strong><small>{dateLabel(tx.date)}{tx.category ? " • "+tx.category : ""}</small>{tx.reference && <small>Ref: {tx.reference}</small>}{tx.details && <small>{tx.details}</small>}</div><strong className="wd-money">{tx.type === "income" ? "+" : "−"}{currency(tx.amount)}</strong></article>)}</div>;
}
export function IplView({ data, variant }: { data: PrototypeIpl; variant: Variant }) {
  const paid = data.months?.filter(m=>m.status==="full").length;
  const adjustments = data.months?.filter(m=>m.status==="credited").length;
  const covered = paid === undefined || adjustments === undefined ? null : paid + adjustments;
  return <><Heading title={"IPL "+data.year} description={data.house ? "Rumah "+data.house.blokRumah : "Status iuran lingkungan"} variant={variant}/>
    {data.failed ? <p role="status" className="wd-empty">Rumah dan status IPL tidak bisa dimuat. Muat ulang halaman.</p> : !data.house ? <div className="wd-empty"><strong>Rumah belum terhubung</strong><p>Status pembayaran belum bisa ditampilkan. Periksa profil atau hubungi pengurus.</p><Link prefetch={false} href="/profil" className="wd-link">Buka profil</Link> · <Link prefetch={false} href="/organisasi" className="wd-link">Pengurus</Link></div> : <>
      <section className="wd-balance"><p className="wd-kicker">Total dibayar {data.year}</p><h2>{currency(data.totalPaid)}</h2><div className="wd-balance-split"><div><small>Bulan tercakup</small><strong>{covered === null ? "Tidak tersedia" : covered+"/"+IPL_MONTHS_PER_YEAR}</strong></div><div><small>Iuran per bulan</small><strong>{currency(IPL_MONTHLY_AMOUNT)}</strong></div></div>{covered !== null && <><progress value={covered} max={IPL_MONTHS_PER_YEAR} aria-label="Bulan tercakup"/><p>{paid} lunas dibayar · {adjustments} ditanggung penyesuaian</p></>}</section>
      <Section title={"Status bulanan "+data.year}>{data.months === null ? <p className="wd-empty" role="status">Status bulanan tidak bisa dimuat. Jumlah yang masih tersedia di atas berasal dari riwayat pembayaran. Muat ulang untuk mencoba lagi.</p> : <div className="wd-months">{data.months.map(m=><div key={m.month} data-status={m.status}><strong>{months[m.month-1]}</strong><span>{m.status==="full" ? "Lunas dibayar" : m.status==="credited" ? "Penyesuaian" : m.status==="partial" ? "Sebagian" : "Belum bayar"}</span>{m.status==="partial" && <small>Sisa {currency(IPL_MONTHLY_AMOUNT-m.paidAmount)}</small>}</div>)}</div>}</Section>
      <Section title={"Riwayat pembayaran "+data.year}>{data.transactions === null ? <p className="wd-empty" role="status">Riwayat tidak bisa dimuat.</p> : !data.transactions.length ? <p className="wd-empty">Belum ada pembayaran tercatat tahun ini.</p> : <Ledger transactions={data.transactions}/>}</Section>
    </>}
    <Link prefetch={false} className="wd-link" href="/ipl">Halaman IPL asli <ArrowRightIcon/></Link>
  </>;
}
export type Filter = { type: string; category: string; block: string; startDate: string; endDate: string };
export function KasView({ variant, hero, transactions, total, categories, blocks, filters, canSubmit }: { variant: Variant; hero: KasRtTotals | null; transactions: TransactionItem[]; total: number; categories: KasRtCategory[]; blocks: string[]; filters: Filter; canSubmit: boolean }) {
  return <><Heading title="Kas RT" description="Transparansi keuangan lingkungan" variant={variant}/>
    <section className="wd-balance"><p className="wd-kicker">Saldo Kas RT</p><h2>{currency(hero?.balance)}</h2><div className="wd-balance-split"><div><small>Pemasukan bulan ini</small><strong>{currency(hero?.thisMonthIncome)}</strong></div><div><small>Pengeluaran bulan ini</small><strong>{currency(hero?.thisMonthExpense)}</strong></div></div></section>
    <div className="wd-utility"><Link prefetch={false} href="/kas-rt/summary">Ringkasan lengkap <ArrowRightIcon/></Link><Link prefetch={false} href="/kas-rt/house-status">Status rumah <ArrowRightIcon/></Link>{canSubmit && <Link prefetch={false} href="/kas-rt/new">Catat IPL (aplikasi asli) <ArrowRightIcon/></Link>}</div>
    <Section title="Transaksi"><form className="wd-filters" action={prototypePath(variant,"kas-rt")} method="get">
      <label>Jenis<select name="type" defaultValue={filters.type}><option value="all">Semua</option><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option></select></label>
      <label>Kategori<select name="category" defaultValue={filters.category}><option value="">Semua</option>{categories.map(c=><option key={c.id} value={c.name}>{c.name}</option>)}</select></label>
      <label>Blok<select name="block" defaultValue={filters.block}><option value="">Semua</option>{blocks.map(b=><option key={b}>{b}</option>)}</select></label>
      <label>Dari<input type="date" name="startDate" defaultValue={filters.startDate}/></label><label>Sampai<input type="date" name="endDate" defaultValue={filters.endDate}/></label>
      <button type="submit">Terapkan</button><Link prefetch={false} href={prototypePath(variant,"kas-rt")} className="wd-link">Reset</Link>
    </form><p className="wd-muted">Menampilkan hingga 10 transaksi terbaru. Data dan filter mengikuti aplikasi asli.</p>{transactions.length ? <Ledger transactions={transactions}/> : <p className="wd-empty">Tidak ada transaksi yang ditampilkan. Bila data tidak tersedia, coba buka halaman asli.</p>}
    <Link prefetch={false} className="wd-link" href={"/kas-rt?"+new URLSearchParams(filters).toString()}>{total>transactions.length ? "Lihat seluruh "+total+" transaksi" : "Buka transaksi di aplikasi asli"} <ArrowRightIcon/></Link></Section>
  </>;
}
function ProductList({ goods, services, compact = false }: { goods: JualanGoodsWithMedia[]; services: JasaServiceWithMedia[]; compact?: boolean }) {
  return <div className="wd-products">{goods.map(g=><article key={"g"+g.id} className="wd-product">{g.primary_image_url ? <img src={g.primary_image_url} alt="" loading="lazy"/> : <div className="wd-image-placeholder"><ShoppingBagIcon/></div>}<div><small>{g.category_name}</small><strong>{g.name}</strong><b>{g.currency_code === "IDR" ? currency(g.final_price) : g.currency_code+" "+g.final_price.toLocaleString("id-ID")}</b><small>{g.owner_display_name}</small>{!compact && <><small>Stok: {g.stock_qty} {g.unit_label}</small>{g.summary && <p>{g.summary}</p>}</>}</div></article>)}{services.map(s=><article key={"s"+s.id} className="wd-product">{s.primary_image_url ? <img src={s.primary_image_url} alt="" loading="lazy"/> : <div className="wd-image-placeholder"><WrenchScrewdriverIcon/></div>}<div><small>Jasa · {s.is_available ? "Tersedia" : "Tidak tersedia"}</small><strong>{s.name}</strong><b>{currency(s.estimated_price)}</b><small>{s.owner_display_name}</small>{!compact && s.description && <p>{s.description}</p>}</div></article>)}{!goods.length && !services.length && <p className="wd-empty">Belum ada listing yang ditampilkan.</p>}</div>;
}
export function MarketView({ variant, goods, services }: { variant: Variant; goods: JualanGoodsWithMedia[]; services: JasaServiceWithMedia[] }) {
  return <><Heading title="Pasar tetangga" description="Produk dan jasa terbaru dari warga" variant={variant}/>
    <p className="wd-muted">Preview listing terbaru. Untuk mencari semua listing, menghubungi penjual, atau mengelola listing, buka marketplace asli.</p>
    <Section title="Jual Beli" link="/jualan"><ProductList goods={goods} services={[]}/></Section>
    <div id="jasa"><Section title="Jasa" link="/jasa"><ProductList goods={[]} services={services}/></Section></div>
  </>;
}
