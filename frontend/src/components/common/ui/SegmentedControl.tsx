type SegmentOption<T extends string> = {
  value: T;
  label: string;
  description?: string;
};

type SegmentedControlProps<T extends string> = {
  value: T;
  options: ReadonlyArray<SegmentOption<T>>;
  onChange: (value: T) => void;
};

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div className="segmented" role="tablist">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            className={`segmented-item${active ? ' active' : ''}`}
            onClick={() => onChange(option.value)}
            role="tab"
            aria-selected={active}
            type="button"
          >
            <span className="segmented-label">{option.label}</span>
            {option.description ? (
              <span className="segmented-description">{option.description}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
