import { useMe } from "@padvinder/api-client";
import { Button, SafetyClearanceDone } from "@padvinder/ui";
import { useSafetyGate } from "../../safety/safety-gate";
import { SubScreen } from "./sub-screen";

/** Meer, Veiligheidstoets: when the test was done this season, or the button to take it. */
export function SafetyTestScreen() {
  const me = useMe();
  const gate = useSafetyGate();
  const clearance = me.data?.safetyClearance;
  return (
    <SubScreen back="/more">
      <h1 className="text-2xl font-bold">Veiligheidstoets</h1>
      {gate.current && clearance ? (
        <SafetyClearanceDone
          passedAt={clearance.passedAt}
          season={clearance.season}
          onReadAgain={gate.readExplanation}
        />
      ) : (
        <Button className="h-14 w-full text-lg" onClick={() => gate.openTest()}>
          Start de toets
        </Button>
      )}
    </SubScreen>
  );
}
