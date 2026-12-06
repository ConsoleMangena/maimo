// Examples a visitor can tap instead of typing. Each one exercises a different
// verdict path, so the demo shows the hard cases without hunting for them.
export const SAMPLE_ANSWER = `There are no tuition refunds for withdrawals after week eight.
The Faculty Appeals Committee decides within 20 working days of a complete appeal.
Remaining tuition must be settled by the end of week eight of the semester (Section 2.5).
The last level of appeal is the Senate Appeals Board.
Students may be represented by a lawyer at an appeal hearing.`;

export const EXAMPLES = [
  {
    label: 'Supported rule',
    text: 'Remaining tuition must be settled by the end of week eight of the semester.',
  },
  {
    label: 'Wrong clause',
    text: 'Remaining tuition must be settled by the end of week eight of the semester (Section 2.11).',
  },
  {
    label: 'Out of date',
    text: "Registration is only confirmed once 50% of the semester's tuition has been paid.",
  },
  {
    label: 'Wrong time',
    text: 'The campus clinic closes at 18:00 on weekdays.',
  },
  {
    label: 'Invented rule',
    text: 'Students may be represented by a lawyer at an appeal hearing.',
  },
  {
    label: 'Whole answer',
    text: SAMPLE_ANSWER,
  },
];
