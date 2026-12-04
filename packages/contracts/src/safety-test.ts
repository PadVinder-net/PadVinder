import { seasonOf } from "./seasons";

export type SafetyTestQuestion = {
  id: string;
  text: string;
  /** The 1-based explanation step a wrong answer shows; 0 is the paragraph `unsafe`. */
  aboutStep: number;
  answers: { id: string; text: string }[];
  correctAnswerId: string;
};

/** The safety test for drain checks, one for all organizations. Provisional text. */
export const SAFETY_TEST = {
  // 2: clearer words for step 7 and the third statement (the maintainer, 4 December 2026). The
  // rules did not change, so a clearance of version 1 stays valid.
  version: 2,
  minimumVersion: 1,
  provisional: true,
  explanation: {
    title: "Zo controleer je een put",
    steps: [
      "Ga altijd met z'n tweeën. Draag allebei een veiligheidshesje. Zet pionnen neer als dat kan.",
      "Neem mee: een puthaak, een lang, stevig schepnet, zachte waterdichte handschoenen, een emmer en je telefoon.",
      "De één let op het verkeer, de ander opent de put.",
      "Kijk eerst naar de wand: welke dieren zie je, en hoeveel?",
      "Schep daarna de hoeken, de bodem en het midden leeg. Doe de dieren in de emmer. Duikt een kikker weg? Probeer het nog een keer.",
      'Tel de dieren in de emmer en vul de controle in de app in. Is de put leeg? Vul dan "Leeg" in.',
      "Als je met de put klaar bent, sluit je de put weer goed af.",
      "Laat de dieren vrij bij het dichtstbijzijnde water, zoals een sloot of vijver.",
    ],
    unsafe:
      'Is het niet veilig, bijvoorbeeld door een auto op de put, druk verkeer of een rooster dat vastzit? Laat de put dan zitten en kies "Niet gelukt".',
  },
  questions: [
    {
      id: "pair",
      text: "Met hoeveel mensen controleer je een put?",
      aboutStep: 1,
      answers: [
        { id: "alone", text: "Alleen" },
        { id: "together", text: "Altijd met z'n tweeën" },
        { id: "whoever", text: "Met wie er net is" },
      ],
      correctAnswerId: "together",
    },
    {
      id: "traffic",
      text: "Wat doe jij terwijl de ander de put opent?",
      aboutStep: 3,
      answers: [
        { id: "watchTraffic", text: "Ik let op het verkeer" },
        { id: "countAnimals", text: "Ik tel alvast de dieren" },
        { id: "walkOn", text: "Ik loop door naar de volgende put" },
      ],
      correctAnswerId: "watchTraffic",
    },
    {
      id: "car",
      text: "Er staat een auto op de put. Wat doe je?",
      aboutStep: 0,
      answers: [
        { id: "waitForever", text: "Ik wacht tot de auto weg is, hoe lang het ook duurt" },
        { id: "failed", text: 'Ik kies "Niet gelukt" en ga verder' },
        { id: "pullGrate", text: "Ik trek het rooster er toch uit" },
      ],
      correctAnswerId: "failed",
    },
    {
      id: "empty",
      text: "Je vindt niets in de put. Vul je dat in?",
      aboutStep: 6,
      answers: [
        { id: "onlyAnimals", text: "Nee, ik vul alleen dieren in" },
        { id: "markEmpty", text: 'Ja, als "Leeg"' },
      ],
      correctAnswerId: "markEmpty",
    },
    {
      id: "release",
      text: "Waar laat je de dieren vrij?",
      aboutStep: 8,
      answers: [
        { id: "nearestWater", text: "Bij het dichtstbijzijnde water" },
        { id: "nextDrain", text: "In de volgende put" },
        { id: "garden", text: "Thuis in de tuin" },
      ],
      correctAnswerId: "nearestWater",
    },
    {
      id: "close",
      text: "Wat doe je met de put als je klaar bent?",
      aboutStep: 7,
      answers: [
        { id: "leaveOpen", text: "Open laten, zodat dieren eruit kunnen" },
        { id: "closeProperly", text: "Weer goed afsluiten" },
      ],
      correctAnswerId: "closeProperly",
    },
  ] satisfies SafetyTestQuestion[],
  declaration: {
    statements: [
      "Ik doe mee als vrijwilliger, op eigen risico. De werkgroep, de coördinatoren en de betrokken organisaties zijn niet aansprakelijk voor schade, letsel of ongelukken.",
      "Ik ben zelf verantwoordelijk voor mijn veiligheid en houd me aan de verkeersregels.",
      "Ik werk zoals in de uitleg en de toets staat.",
    ],
    insurance: {
      title: "Verzekering",
      paragraphs: [
        "Je bent verzekerd. Eerst via je eigen verzekering. Keert die niet uit? Dan heeft de gemeente Enschede een vrijwilligersverzekering als vangnet.",
      ],
      steps: [
        "Kijk eerst of je de schade kunt melden bij je eigen verzekering of bij die van de organisatie. Keert die niet uit? Dan moet je dat op papier laten zien.",
        "Vul het schadeformulier in en mail het naar info@m-pact.nl. M-Pact neemt contact met je op en geeft de schade door aan de gemeente.",
        "De gemeente meldt de schade bij Centraal Beheer. Die neemt contact met je op.",
      ],
      moreInformationUrl: "https://www.m-pact.nl/blog/vrijwilligersverzekering",
    },
  },
};

/** Passed when every question is answered once, and right. */
export function gradeSafetyTest(answers: { questionId: string; answerId: string }[]): {
  passed: boolean;
  wrongQuestionIds: string[];
} {
  const wrongQuestionIds = SAFETY_TEST.questions
    .filter((question) => {
      const given = answers.filter((answer) => answer.questionId === question.id);
      return given.length !== 1 || given[0]!.answerId !== question.correctAnswerId;
    })
    .map((question) => question.id);
  const knownIds = new Set<string>(SAFETY_TEST.questions.map((question) => question.id));
  const unknown = answers.some((answer) => !knownIds.has(answer.questionId));
  return { passed: wrongQuestionIds.length === 0 && !unknown, wrongQuestionIds };
}

/** A clearance counts for the season it was passed in, from `minimumVersion` on. */
export function isClearanceCurrent(
  clearance: { season: number; testVersion: number },
  now: Date,
): boolean {
  return clearance.season === seasonOf(now) && clearance.testVersion >= SAFETY_TEST.minimumVersion;
}
