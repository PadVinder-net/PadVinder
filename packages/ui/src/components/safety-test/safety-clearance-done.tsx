import { formatDate } from "../../lib/format";
import { TextButton } from "../text-button";

export type SafetyClearanceDoneProps = {
  passedAt: string | Date;
  season: number;
  onReadAgain(): void;
};

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-8 shrink-0 text-green-800"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function SafetyClearanceDone({ passedAt, season, onReadAgain }: SafetyClearanceDoneProps) {
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-3">
        <CheckIcon />
        <div className="text-lg">
          <p>Gedaan op {formatDate(passedAt)}.</p>
          <p>Geldig tot en met 31 oktober {season}.</p>
        </div>
      </div>
      <TextButton onClick={onReadAgain} className="-ml-3">
        Lees de uitleg opnieuw
      </TextButton>
    </div>
  );
}
