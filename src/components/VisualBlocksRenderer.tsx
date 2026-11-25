import React, { useState } from 'react';
import { ActivityElement } from '../types/lms';
import { groupElementsIntoRows } from '../data/builderCatalog';
import { ActivityElementRenderer } from './ActivityElementRenderer';

interface VisualBlocksRendererProps {
  elements: ActivityElement[];
  readOnly?: boolean;
  showResults?: boolean;
  answers?: Record<string, unknown>;
  onAnswerChange?: (elementId: string, val: unknown) => void;
}

export const VisualBlocksRenderer: React.FC<VisualBlocksRendererProps> = ({
  elements,
  readOnly = false,
  showResults = false,
  answers,
  onAnswerChange,
}) => {
  const [localAnswers, setLocalAnswers] = useState<Record<string, unknown>>({});
  const effectiveAnswers = answers ?? localAnswers;

  const handleChange = (elementId: string, val: unknown) => {
    if (onAnswerChange) {
      onAnswerChange(elementId, val);
    } else {
      setLocalAnswers((prev) => ({ ...prev, [elementId]: val }));
    }
  };

  const rows = groupElementsIntoRows(elements);

  return (
    <div className="space-y-4">
      {rows.map((row) => (
        <div
          key={row.id}
          className={
            row.isTwoCol
              ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch'
              : 'grid grid-cols-1 gap-4'
          }
        >
          {row.items.map(({ element, index }) => (
            <div key={element.id} className="min-w-0">
              <ActivityElementRenderer
                element={element}
                index={index}
                value={effectiveAnswers[element.id]}
                onChange={(val) => handleChange(element.id, val)}
                readOnly={readOnly}
                showResults={showResults}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
