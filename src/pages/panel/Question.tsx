// The agent's questions, one at a time, with choices to click and room for an
// answer of your own.

import type { SubmitEvent } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Questionnaire, QuestionnaireActions, QuestionnaireChoice, QuestionnaireChoiceDescription, QuestionnaireChoices,
  QuestionnaireDescription, QuestionnaireError, QuestionnaireInput, QuestionnaireItem, QuestionnaireNext,
  QuestionnairePrevious, QuestionnaireProgress, QuestionnaireSkip, QuestionnaireSubmit, QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import type { Answers, ItemOf } from "../../types.ts";
import { focusInput } from "./Composer.tsx";
import { api } from "./store.ts";

export function Question({ slot, item }: { slot: number; item: ItemOf<"question"> }) {
  const { title, questions, answer } = item;
  const answered = (answers: Answers) => {
    api.send("panel:reply", { slot, id: item.id, answers });
    focusInput();
  };

  // A typed answer comes back under the question's own name, together with the
  // picked choices. The agent wants it in its own field.
  const submit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const answers: Answers = {};
    for (const { name, choices, multiple, input } of questions) {
      const given = form.getAll(name).filter((value): value is string => typeof value === "string" && value !== "");
      const picked = given.filter((value) => choices?.some((c) => c.value === value));
      const typed = given.find((value) => !picked.includes(value));
      if (picked.length) answers[name] = multiple ? picked : picked[0];
      if (typed && input) answers[input] = typed;
    }
    answered(answers);
  };

  if (answer) {
    return (
      <Bubble variant="needs">
        <BubbleContent>
          <div className="font-medium">{title}</div>
          <div className="mt-1 text-muted-foreground">{answer}</div>
        </BubbleContent>
      </Bubble>
    );
  }

  const several = questions.length > 1;
  return (
    <Bubble variant="needs" className="w-full max-w-full">
      <BubbleContent className="w-full">
        <Questionnaire onSubmit={submit} className="gap-3">
          {several && <QuestionnaireProgress />}
          {questions.map((q) => (
            <QuestionnaireItem key={q.name} name={q.name} required={q.required} multiple={q.multiple} className="gap-2">
              <QuestionnaireTitle className="mb-0! text-sm">{several ? q.text || q.title : title}</QuestionnaireTitle>
              {!several && q.text && <QuestionnaireDescription>{q.text}</QuestionnaireDescription>}
              <QuestionnaireChoices className="gap-1.5">
                {(q.choices ?? []).map((choice) => (
                  <QuestionnaireChoice key={choice.value} value={choice.value} className="min-h-0 gap-2.5 rounded-xl px-3 py-2">
                    {choice.label}
                    {choice.description && <QuestionnaireChoiceDescription>{choice.description}</QuestionnaireChoiceDescription>}
                  </QuestionnaireChoice>
                ))}
                {q.input && (
                  <QuestionnaireInput
                    className="rounded-xl bg-background"
                    aria-label="Your own answer"
                    placeholder={q.choices ? "Or type your own answer" : "Type your answer"}
                  />
                )}
              </QuestionnaireChoices>
              <QuestionnaireError />
            </QuestionnaireItem>
          ))}
          <QuestionnaireActions>
            <QuestionnairePrevious size="sm" />
            <QuestionnaireSkip size="sm" />
            <QuestionnaireNext size="sm" />
            <QuestionnaireSubmit size="sm">Send</QuestionnaireSubmit>
          </QuestionnaireActions>
        </Questionnaire>
      </BubbleContent>
    </Bubble>
  );
}
