package ir.raha.gap
import org.junit.Assert.*
import org.junit.Test
class ProtocolPolicyTest {
 @Test fun acceptsCurrentServer() { assertTrue(ProtocolPolicy.supports(1,"1.0.4")); assertTrue(ProtocolPolicy.supports(1,"1.1.0")); assertFalse(ProtocolPolicy.supports(1,"1.1.0-preview")); assertTrue(ProtocolPolicy.supports(1,"1.0.0")); assertTrue(ProtocolPolicy.supports(1,"1.0.1")); assertTrue(ProtocolPolicy.supports(1,"1.0.2")); assertTrue(ProtocolPolicy.supports(1,"1.0.3")) }
 @Test fun preservesPreviousServerCompatibility() { assertTrue(ProtocolPolicy.supports(1,"0.12.0")); assertTrue(ProtocolPolicy.supports(1,"0.13.0")) }
 @Test fun refusesUnknownProtocolsAndServers() { assertFalse(ProtocolPolicy.supports(2,"0.13.0")); assertFalse(ProtocolPolicy.supports(1,"0.14.0")); assertFalse(ProtocolPolicy.supports(1,"0.13.0-evil")) }
}
