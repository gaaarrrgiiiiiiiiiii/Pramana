import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, FileSearch, Languages, MapPin } from "lucide-react";
import styles from "./landing.module.css";

export default function LandingPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/landing" aria-label="PRAMANA home">
          PRAMANA
        </Link>
        <Link className={styles.enter} href="/login">
          Enter demo <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </header>

      <section className={styles.intro} aria-labelledby="landing-heading">
        <div className={styles.heading}>
          <h1 id="landing-heading">Investigative <strong>Intelligence</strong></h1>
          <p className={styles.status}>Historical FIR dataset</p>
        </div>

        <div className={styles.overview}>
          <div className={styles.copy}>
            <p>
              Explore case locations on a map and see how records connect to
              stations and crime categories.
            </p>
            <p>Built around a <strong>Karnataka</strong> sample catalog.</p>
          </div>

          <dl className={styles.cards}>
            <div className={styles.card}>
              <dt>Source citations</dt>
              <dd>Trace answers to case records</dd>
              <FileSearch size={21} strokeWidth={1.35} aria-hidden="true" />
            </div>
            <div className={styles.card}>
              <dt>Bilingual search</dt>
              <dd>English &amp; Kannada</dd>
              <Languages size={21} strokeWidth={1.35} aria-hidden="true" />
            </div>
          </dl>
        </div>
      </section>

      <div className={styles.earthStage}>
        <figure className={styles.earth}>
          {/* Dotted projection from Natural Earth 1:110m public-domain land data. */}
          <Image className={styles.globe} src="/pramana-earth.webp" alt="" width={1600} height={610} preload />
          <figcaption className={styles.location}>
            <MapPin size={16} strokeWidth={2.1} aria-hidden="true" />
            Karnataka, India
          </figcaption>
        </figure>
      </div>
    </main>
  );
}
