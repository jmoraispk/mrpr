import { config, type IconDefinition } from '@fortawesome/fontawesome-svg-core'
import '@fortawesome/fontawesome-svg-core/styles.css'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'

// The stylesheet is imported above, so the library adds no <style> of its own.
config.autoAddCss = false

/** A Font Awesome icon beside a label, or alone where the control has its own name. */
export function Icon({ icon }: { icon: IconDefinition }) {
  return <FontAwesomeIcon icon={icon} aria-hidden="true" className="q-icon" />
}
