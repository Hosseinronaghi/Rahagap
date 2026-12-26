package ir.raha.gap
import org.junit.Assert.*
import org.junit.Test
class NativeFileAssemblerTest {
 private val id="12121212-1212-4121-8121-121212121212"
 @Test fun fullTwentyMiBIsByteIdentical(){val a=NativeFileAssembler();a.begin(id,NativeFileAssembler.MAX_BYTES);for(n in 0 until 80)a.part(id,n,ByteArray(262144){((n*7+it)%251).toByte()});val out=a.finish(id);assertEquals(NativeFileAssembler.MAX_BYTES,out.size);for(n in 0 until 80)assertEquals(((n*7+919)%251).toByte(),out[n*262144+919])}
 @Test fun oversizeRejected(){val a=NativeFileAssembler();assertThrows(IllegalArgumentException::class.java){a.begin(id,NativeFileAssembler.MAX_BYTES+1)}}
 @Test fun outOfOrderAndIncompleteRejected(){val a=NativeFileAssembler();a.begin(id,20);assertThrows(IllegalArgumentException::class.java){a.part(id,1,ByteArray(10))};a.part(id,0,ByteArray(10));assertThrows(IllegalArgumentException::class.java){a.finish(id)}}
 @Test fun clearDropsTransferAndAllowsFreshOne(){val a=NativeFileAssembler();a.begin(id,10);a.part(id,0,ByteArray(10));a.clear();assertThrows(IllegalStateException::class.java){a.finish(id)};a.begin(id,1);a.part(id,0,byteArrayOf(9));assertArrayEquals(byteArrayOf(9),a.finish(id))}
}
