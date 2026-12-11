import { useId } from 'react';
import { spark } from '../lib/curve';

export interface SparklineProps {
    readonly values: readonly number[];
    readonly color: string;
    readonly height?: number;
    readonly className?: string;
}

/** A small smooth area with its line, stretched to its box; decoration only (`aria-hidden`). */
export function Sparkline({ values, color, height = 44, className }: SparklineProps) {
    const gradientId = `spark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const { line, area } = spark(values, 200, height, 8);
    return (
        <svg
            viewBox={`0 0 200 ${height}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            className={`block w-full ${className ?? ''}`}
            style={{ height }}
        >
            <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={color} stopOpacity={0.28} />
                    <stop offset="1" stopColor={color} stopOpacity={0} />
                </linearGradient>
            </defs>
            <path d={area} fill={`url(#${gradientId})`} />
            <path
                d={line}
                fill="none"
                stroke={color}
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );
}
