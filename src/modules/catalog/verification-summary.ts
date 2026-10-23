type DocRow = { category: string; status: string };

const AREA_LABELS: { label: string; categories: string[] }[] = [
  { label: 'Ownership papers', categories: ['OWNERSHIP', 'MUTATION'] },
  { label: 'Sale deed', categories: ['SALE_DEED', 'PREVIOUS_SALE_DEED'] },
  { label: 'Encumbrance', categories: ['ENCUMBRANCE', 'LOAN_MORTGAGE'] },
  { label: 'Tax and approvals', categories: ['TAX', 'APPROVALS', 'RERA'] },
];

export type VerificationCheck = {
  label: string;
  detail: string;
};

export type VerificationReport = {
  checkedOn: string | null;
  checks: VerificationCheck[];
  areas: string[];
  note: string;
};

/** Public summary only. Document titles, files, notes, and inspection photos stay off this object. */
export function buildVerificationReport(input: {
  verifiedOn: Date | string | null;
  documents: DocRow[];
  inspectionCompleted: boolean;
}): VerificationReport {
  const cleared = input.documents.filter((doc) => doc.status === 'VERIFIED');
  const areas = AREA_LABELS.filter((area) =>
    cleared.some((doc) => area.categories.includes(doc.category)),
  ).map((area) => area.label);

  const documentDetail =
    cleared.length > 0
      ? `${cleared.length} record${cleared.length === 1 ? '' : 's'} cleared. The files stay private.`
      : 'Cleared before this home was published. The files stay private.';

  const inspectionDetail = input.inspectionCompleted
    ? 'A visit was completed. Photos and notes stay private.'
    : 'Covered before this home was published.';

  const checkedOn =
    input.verifiedOn == null
      ? null
      : input.verifiedOn instanceof Date
        ? input.verifiedOn.toISOString()
        : String(input.verifiedOn);

  return {
    checkedOn,
    checks: [
      { label: 'Document review', detail: documentDetail },
      { label: 'Legal review', detail: 'Finished before the listing went live.' },
      { label: 'Site inspection', detail: inspectionDetail },
    ],
    areas,
    note: 'This is a summary of the checks Titlefolio finished. It is not a government title guarantee.',
  };
}
