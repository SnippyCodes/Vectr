import React, { useRef, useState } from 'react';

/**
 * SpotlightCard — React Bits inspired interactive spotlight card.
 * Dynamically tracks cursor position and renders a smooth radial gradient
 * spotlight behind borders and content for an ultra-premium, handcrafted aesthetic.
 */
export default function SpotlightCard({
    children,
    className = '',
    spotlightColor = 'rgba(245, 158, 11, 0.14)', // subtle amber default
    borderColor = 'rgba(255, 255, 255, 0.08)',
    onClick,
    ...props
}) {
    const cardRef = useRef(null);
    const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });
    const [isHovered, setIsHovered] = useState(false);

    const handleMouseMove = (e) => {
        if (!cardRef.current) return;
        const rect = cardRef.current.getBoundingClientRect();
        setMousePosition({
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        });
    };

    return (
        <div
            ref={cardRef}
            onMouseMove={handleMouseMove}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onClick={onClick}
            className={`relative rounded-2xl overflow-hidden transition-all duration-300 ${className}`}
            style={{
                borderColor: borderColor,
            }}
            {...props}
        >
            {/* Dynamic Spotlight Glow */}
            <div
                className="pointer-events-none absolute -inset-px transition-opacity duration-300 ease-out z-0"
                style={{
                    opacity: isHovered ? 1 : 0,
                    background: `radial-gradient(450px circle at ${mousePosition.x}px ${mousePosition.y}px, ${spotlightColor}, transparent 80%)`,
                }}
            />

            {/* Inner Content Container */}
            <div className="relative z-10 w-full h-full">
                {children}
            </div>
        </div>
    );
}
