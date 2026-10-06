import React, { useEffect, useState } from 'react';

/**
 * CountUp — React Bits animated numerical counter.
 * Incrementally animates numbers up to their destination value.
 */
export default function CountUp({
    to = 0,
    from = 0,
    duration = 1.2,
    decimals = 0,
    prefix = '',
    suffix = '',
    className = '',
}) {
    const [count, setCount] = useState(from);

    useEffect(() => {
        let startTime = null;
        let animationFrame = null;
        const targetValue = Number(to) || 0;
        const startValue = Number(from) || 0;
        const totalDuration = duration * 1000;

        const updateCounter = (currentTime) => {
            if (!startTime) startTime = currentTime;
            const progress = Math.min((currentTime - startTime) / totalDuration, 1);
            
            // Ease out quad
            const easeProgress = 1 - (1 - progress) * (1 - progress);
            const currentVal = startValue + (targetValue - startValue) * easeProgress;
            
            setCount(currentVal);

            if (progress < 1) {
                animationFrame = requestAnimationFrame(updateCounter);
            } else {
                setCount(targetValue);
            }
        };

        animationFrame = requestAnimationFrame(updateCounter);

        return () => {
            if (animationFrame) cancelAnimationFrame(animationFrame);
        };
    }, [to, from, duration]);

    return (
        <span className={className}>
            {prefix}
            {count.toFixed(decimals)}
            {suffix}
        </span>
    );
}
