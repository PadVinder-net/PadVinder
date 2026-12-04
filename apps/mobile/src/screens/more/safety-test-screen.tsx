import { useMe } from "@padvinder/api-client";
import { seasonOf } from "@padvinder/contracts";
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
        <>
          <p className="text-lg">
            Voordat je putten controleert, doe je de veiligheidstoets. Je leest hoe je veilig een
            put controleert, beantwoordt zes vragen en gaat akkoord met de afspraken. De toets geldt
            voor dit seizoen, tot en met 31 oktober {seasonOf(new Date())}.
          </p>
          <Button className="h-14 w-full text-lg" onClick={() => gate.openTest()}>
            Start de toets
          </Button>
        </>
      )}
    </SubScreen>
  );
}
