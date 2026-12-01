import { Check, Database, ShieldCheck } from "lucide-react";
import styles from "./AuditTrail.module.css";

export default function AuditTrail({ auditTrail }: { auditTrail: string[] }) {
  if (!auditTrail.length) return <p className={styles.empty}>Run a case search to see its evidence checks.</p>;

  return (
    <ol className={styles.timeline}>
      {auditTrail.map((step, index) => {
        const Icon = step === "Account scope applied" ? ShieldCheck :
          step === "Synthetic case catalog checked" ? Database : Check;
        return (
          <li key={`${index}-${step}`}>
            <span className={styles.mark}><Icon size={14} aria-hidden="true" /></span>
            <span>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}
