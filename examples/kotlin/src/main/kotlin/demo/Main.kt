package demo

import java.util.Locale
import kotlin.math.max

data class User(val name: String, val age: Int)

fun greet(user: User): String {
    return if (user.age >= 18) "Hello, ${user.name}" else "Hi, ${user.name.uppercase(Locale.ROOT)}"
}

fun main() {
    val users = listOf(User("ada", 36), User("linus", 17), User("grace", 85))
    for (u in users) {
        println(greet(u))
    }
    println(max(1, 2))
}
