import re
import sys

def validate_prompt(content: str) -> list:
    errors = []
    
    # 1. Check for Persona
    if not re.search(r'role|persona|identity|you are', content, re.I):
        errors.append("MISSING: Persona/Role definition.")
        
    # 2. Check for XML Delineation (at least some tags)
    if not re.search(r'<.*?>', content):
        errors.append("WARNING: No XML tags found for delineation. Use <instructions>, <constraints>, etc.")
        
    # 3. Check for Negative Constraints
    if not re.search(r'never|do not|avoid|forbidden|prohibited', content, re.I):
        errors.append("MISSING: Negative constraints (what the agent should NOT do).")
        
    # 4. Check for Output Contract
    if not re.search(r'format|schema|output|verdict', content, re.I):
        errors.append("MISSING: Clear output format or contract.")
        
    # 5. Check for Self-Correction
    if not re.search(r'verify|check|review|critique', content, re.I):
        errors.append("WARNING: No self-correction or verification step instructed.")
        
    return errors

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python prompt_validator.py <file_path>")
        sys.exit(1)
        
    file_path = sys.argv[1]
    try:
        with open(file_path, "r") as f:
            content = f.read()
        
        errs = validate_prompt(content)
        if not errs:
            print(f"✅ Prompt {file_path} is COMPLIANT with 2025 standards.")
        else:
            print(f"❌ Prompt {file_path} has issues:")
            for e in errs:
                print(f"  - {e}")
    except Exception as e:
        print(f"Error reading file: {e}")
        sys.exit(1)
