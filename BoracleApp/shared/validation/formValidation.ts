/**
 * Form validation utilities
 * Reusable across profile, registration, login, and other forms
 * 
 * Usage:
 *   import { useFormValidation } from '@/shared/validation/formValidation';
 *   const { validateField, validateAll } = useFormValidation(language);
 * 
 * To add new validation rules:
 *   1. Add new rules array (e.g., emailRules, phoneRules)
 *   2. Add method to FormValidator class
 *   3. Update useFormValidation hook
 */

import { useMemo, useCallback } from 'react';

export type ValidationRule<T = string> = {
  validate: (value: T) => boolean;
  messageVi: string;
  messageEn: string;
};

export type FieldValidator = {
  rules: ValidationRule[];
  getMessage: (lang: 'vi' | 'en') => string | null;
};

export type ValidationResult = {
  isValid: boolean;
  errors: Record<string, string>;
};

// ============================================
// PROFILE VALIDATION RULES
// ============================================

export const fullNameRules: ValidationRule[] = [
  {
    validate: (v) => v.trim().length > 0,
    messageVi: 'Họ và tên không được để trống',
    messageEn: 'Full name is required',
  },
  {
    validate: (v) => v.trim().length >= 2,
    messageVi: 'Họ và tên phải có ít nhất 2 ký tự',
    messageEn: 'Full name must be at least 2 characters',
  },
  {
    validate: (v) => v.trim().length <= 50,
    messageVi: 'Họ và tên không được quá 50 ký tự',
    messageEn: 'Full name must not exceed 50 characters',
  },
  {
    validate: (v) => /^[a-zA-ZÀ-ỹ\s]+$/.test(v.trim()),
    messageVi: 'Họ và tên chỉ được chứa chữ cái và khoảng trắng',
    messageEn: 'Full name can only contain letters and spaces',
  },
];

export const heightRules: ValidationRule<string>[] = [
  {
    validate: (v) => {
      if (!v) return true; // Optional field
      const num = parseFloat(v);
      return !isNaN(num) && num >= 120 && num <= 250;
    },
    messageVi: 'Chiều cao phải từ 120 - 250 cm',
    messageEn: 'Height must be between 120 - 250 cm',
  },
];

export const weightRules: ValidationRule<string>[] = [
  {
    validate: (v) => {
      if (!v) return true; // Optional field
      const num = parseFloat(v);
      return !isNaN(num) && num >= 30 && num <= 300;
    },
    messageVi: 'Cân nặng phải từ 30 - 300 kg',
    messageEn: 'Weight must be between 30 - 300 kg',
  },
];

// ============================================
// VALIDATOR CLASS
// ============================================

export class FormValidator {
  private errors: Record<string, string> = {};

  validateFullName(value: string, lang: 'vi' | 'en' = 'vi'): string | null {
    for (const rule of fullNameRules) {
      if (!rule.validate(value)) {
        return lang === 'vi' ? rule.messageVi : rule.messageEn;
      }
    }
    return null;
  }

  validateHeight(value: string, lang: 'vi' | 'en' = 'vi'): string | null {
    for (const rule of heightRules) {
      if (!rule.validate(value)) {
        return lang === 'vi' ? rule.messageVi : rule.messageEn;
      }
    }
    return null;
  }

  validateWeight(value: string, lang: 'vi' | 'en' = 'vi'): string | null {
    for (const rule of weightRules) {
      if (!rule.validate(value)) {
        return lang === 'vi' ? rule.messageVi : rule.messageEn;
      }
    }
    return null;
  }

  validateAll(
    data: {
      fullName: string;
      height?: string;
      weight?: string;
    },
    lang: 'vi' | 'en' = 'vi'
  ): ValidationResult {
    this.errors = {};

    const fullNameError = this.validateFullName(data.fullName, lang);
    if (fullNameError) this.errors.fullName = fullNameError;

    const heightError = this.validateHeight(data.height || '', lang);
    if (heightError) this.errors.height = heightError;

    const weightError = this.validateWeight(data.weight || '', lang);
    if (weightError) this.errors.weight = weightError;

    return {
      isValid: Object.keys(this.errors).length === 0,
      errors: this.errors,
    };
  }

  getErrors(): Record<string, string> {
    return { ...this.errors };
  }

  clearErrors(): void {
    this.errors = {};
  }
}

// ============================================
// HOOK FOR REAL-TIME VALIDATION
// ============================================

export function useFormValidation(language: 'vi' | 'en') {
  const validator = useMemo(() => new FormValidator(), []);

  const validateField = useCallback(
    (field: 'fullName' | 'height' | 'weight', value: string): string | null => {
      switch (field) {
        case 'fullName':
          return validator.validateFullName(value, language);
        case 'height':
          return validator.validateHeight(value, language);
        case 'weight':
          return validator.validateWeight(value, language);
        default:
          return null;
      }
    },
    [validator, language]
  );

  const validateAll = useCallback(
    (data: { fullName: string; height?: string; weight?: string }): ValidationResult => {
      return validator.validateAll(data, language);
    },
    [validator, language]
  );

  return { validateField, validateAll, validator };
}
