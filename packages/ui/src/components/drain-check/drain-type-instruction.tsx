import { Button } from "../ui/button";

export type DrainTypeInstructionProps = {
  type: string;
  /** `video` is the video's URL. */
  instruction: { steps: string[]; video?: string };
  onNext(): void;
};

export function DrainTypeInstruction({ type, instruction, onNext }: DrainTypeInstructionProps) {
  return (
    <div className="flex flex-col gap-4 p-4">
      <h1 className="text-xl font-semibold">Zo open je deze put</h1>
      <p className="text-base">Type: {type}</p>
      {instruction.video ? (
        <video
          controls
          preload="none"
          playsInline
          src={instruction.video}
          className="w-full rounded-xl"
        />
      ) : null}
      <ol className="flex list-decimal flex-col gap-2 pl-6 text-base">
        {instruction.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <Button type="button" onClick={onNext} className="h-12 w-full text-base">
        Verder
      </Button>
    </div>
  );
}
