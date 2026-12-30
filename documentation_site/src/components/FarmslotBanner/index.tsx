import type React from 'react';
import Link from '@docusaurus/Link';
import useBaseUrl from '@docusaurus/useBaseUrl';
import styles from './styles.module.css';

export default function FarmslotBanner(): React.JSX.Element {
  return (
    <aside className={styles.banner} aria-label="Built and validated with Farmslot">
      <img src={useBaseUrl('/img/farmslot-logo.svg')} alt="" width={48} height={48} />
      <div>
        <strong>Built &amp; validated with Farmslot</strong>
        <p>
          AudioLab is the open source reference project for{' '}
          <Link href="https://farmslot.io">Farmslot</Link>, which runs coding agents on your own
          machines and checks their work in the real app.{' '}
          <Link href="https://github.com/deeeed/farmslot">See the code</Link>.
        </p>
      </div>
    </aside>
  );
}
