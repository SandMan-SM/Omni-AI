'use client';

import { useEffect, useRef } from 'react';
import styles from './article.module.css';

export function ArticleHeadline({ title }: { title: string }) {
  const headline = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const element = headline.current;
    if (!element) return;
    let active = true;
    let width = 0;
    const fit = () => {
      if (!active) return;
      element.style.removeProperty('font-size');
      const fits = () => element.getBoundingClientRect().height <= parseFloat(getComputedStyle(element).lineHeight) * 3 + 1;
      if (fits()) return;
      let high = parseFloat(getComputedStyle(element).fontSize);
      let low = Math.min(high, 10);
      for (let step = 0; step < 8; step++) {
        const size = (low + high) / 2;
        element.style.fontSize = size + 'px';
        if (fits()) low = size; else high = size;
      }
      element.style.fontSize = low + 'px';
    };
    const observer = new ResizeObserver(entries => {
      const next = entries[0].contentRect.width;
      if (next !== width) { width = next; fit(); }
    });
    observer.observe(element);
    fit();
    document.fonts.ready.then(fit);
    return () => { active = false; observer.disconnect(); };
  }, [title]);
  return <h1 ref={headline} data-long={title.length > 66 ? 'true' : undefined} className={styles.title}>{title}</h1>;
}
