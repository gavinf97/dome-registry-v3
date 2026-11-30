/** The value of the input, select or textarea an event came from. */
export function val(event: Event): string {
  return (event.target as HTMLInputElement).value;
}

export function checked(event: Event): boolean {
  return (event.target as HTMLInputElement).checked;
}
