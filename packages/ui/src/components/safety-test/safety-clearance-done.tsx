import { formatDate } from "../../lib/format";
import { TextButton } from "../text-button";

export type SafetyClearanceDoneProps = {
  passedAt: string | Date;
  season: number;
  onReadAgain(): void;
};

export function SafetyClearanceDone({ passedAt, season, onReadAgain }: SafetyClearanceDoneProps) {
  return (
    <div className="flex flex-col items-start gap-1">
      <p className="text-lg">
        Gedaan op {formatDate(passedAt)}. Geldig tot en met 31 oktober {season}.
      </p>
      <TextButton onClick={onReadAgain} className="-ml-3">
        Lees de uitleg opnieuw
      </TextButton>
    </div>
  );
}
