import React from 'react';

interface RevealTextProps {
  text: string;
}

/** Judul yang muncul huruf demi huruf; pembaca layar tetap menerima kalimat utuh. */
export default function RevealText({ text }: RevealTextProps) {
  let letterIndex = 0;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.split(' ').map((word, wordIndex) => (
          <React.Fragment key={wordIndex}>
            {wordIndex > 0 && ' '}
            <span className="inline-block">
              {Array.from(word).map((letter, i) => (
                <span key={i} className="reveal-letter" style={{ animationDelay: `${Math.min(letterIndex++ * 28, 900)}ms` }}>
                  {letter}
                </span>
              ))}
            </span>
          </React.Fragment>
        ))}
      </span>
    </>
  );
}
