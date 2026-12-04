import { Button } from "../../button";

export function ComposerSamplePrompt(props: { text: string; onInsert: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" class="composer-sample-prompt" onClick={props.onInsert}>
      {props.text}
    </Button>
  );
}
