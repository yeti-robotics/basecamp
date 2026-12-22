import type { ChangeEvent, FormEvent } from 'react';

export function submitForm(form: { handleSubmit: () => Promise<void> }) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void form.handleSubmit();
  };
}

export function stringField(field: {
  name: string;
  state: { value: string };
  handleBlur: () => void;
  handleChange: (value: string) => void;
}) {
  return {
    name: field.name,
    value: field.state.value,
    onBlur: field.handleBlur,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      field.handleChange(event.currentTarget.value),
  };
}
