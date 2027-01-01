import type { AssistantSettings } from '../shared/assistant.ts';

const styles: Record<AssistantSettings['style'], string> = {
  butler: 'Butler: Polite and discreet',
  friendly: 'Friendly: Warm and encouraging',
  brief: 'Brief: Short answers',
};

export default {
  title: 'Assistant',
  name: 'Name',
  style: 'Style',
  styles,
  wishes: 'Your wishes',
  wishesPlaceholder: 'Use metric units. Call me by my first name.',
  save: 'Save',
  saved: 'Saved',
  readError: 'Assistant settings could not be loaded.',
  saveError: 'Assistant settings could not be saved.',
  invalid: 'Enter a name of up to 30 characters.',
  privacyNote: "These settings, the date and time, and which permissions are off are sent to your assistant's service with each message.",
};
