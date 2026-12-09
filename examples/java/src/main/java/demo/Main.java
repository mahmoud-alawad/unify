package demo;

import java.util.*;
import java.util.stream.Collectors;

public class Main {
  record User(String name, int age) {}

  static String greet(User user) {
    if (user.age() >= 18) {
      return "Hello, " + user.name();
    } else {
      return "Hi, " + user.name().toUpperCase();
    }
  }

  public static void main(String[] args) {
    List<User> users = List.of(new User("ada", 36), new User("linus", 17), new User("grace", 85));
    String adults =
        users.stream().filter(u -> u.age() >= 18).map(User::name).collect(Collectors.joining(", "));
    for (User u : users) {
      System.out.println(greet(u));
    }
    System.out.println(adults);
  }
}
