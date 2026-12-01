"use client";
import React from "react";
import { Languages } from "lucide-react";

export const SUPPORTED_LANGUAGES: { code: string; label: string; native: string }[] = [
  { code: "Kannada",   label: "Kannada",   native: "ಕನ್ನಡ" },
  { code: "English",   label: "English",   native: "English" },
];

interface LanguageSelectorProps {
  currentLanguage: string;
  onLanguageChange: (lang: string) => void;
}

export default function LanguageSelector({ currentLanguage, onLanguageChange }: LanguageSelectorProps) {
  return (
    <div className="flex items-center space-x-2 bg-[#0b110e] border border-[#24332a] px-2 min-h-[37px] rounded-lg">
      <Languages className="w-4 h-4 text-[#28d782] flex-shrink-0" />
      <select
        aria-label="Reply language"
        value={currentLanguage}
        onChange={(e) => onLanguageChange(e.target.value)}
        className="max-w-[125px] bg-[#0b110e] text-[#edf4ef] text-xs rounded px-1 py-1 cursor-pointer"
      >
        {SUPPORTED_LANGUAGES.map(l => (
          <option key={l.code} value={l.code}>
            {l.native} — {l.label}
          </option>
        ))}
      </select>
    </div>
  );
}
