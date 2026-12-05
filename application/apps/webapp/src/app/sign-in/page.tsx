import Image from 'next/image';
import mark from './brand/qdf-mark.png';
import riderLandscape from './brand/qdf-rider-landscape.webp';
import routeMap from './brand/qdf-route-map.webp';
import styles from './page.module.css';

export default function SignInPage() {
  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <Image src={mark} alt="" width={42} height={42} unoptimized />
            <span>
              Quick &amp;
              <br />
              Dirty Fix
            </span>
          </div>
          <button className={styles.siteButton} type="button" disabled title="Currently not available">
            Visit QDF <span className={styles.externalArrow} aria-hidden="true" />
          </button>
        </header>

        <main className={styles.hero}>
          <section className={styles.intro} aria-labelledby="qdf-headline">
            <p className={styles.motto}>Fast, minimum effective.</p>
            <h1 id="qdf-headline" className={styles.headline}>
              Shop in natural language
            </h1>
            <p className={styles.description}>
              Ask about stock and prepare a demo order in the QDF storefront, built with AWS serverless architecture.
            </p>

            {/* Cognito sign-in requires a full-page OAuth redirect. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a className={styles.signIn} href="/api/auth/sign-in">
              Sign in with Cognito <span aria-hidden="true">→</span>
            </a>

            <Image
              src={riderLandscape}
              alt=""
              className={styles.landscape}
              sizes="(max-width: 48rem) 90vw, 33vw"
              unoptimized
            />
          </section>

          <figure className={styles.map}>
            <Image
              src={routeMap}
              alt="An illustrated cycling map with orange routes connecting small, reusable workflows."
              sizes="(max-width: 48rem) 90vw, 52vw"
              unoptimized
              preload
            />
          </figure>
        </main>
      </div>
    </div>
  );
}
